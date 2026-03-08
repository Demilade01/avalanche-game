// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@chainlink/contracts/src/v0.8/vrf/dev/VRFConsumerBaseV2Plus.sol";
import "@chainlink/contracts/src/v0.8/vrf/dev/interfaces/IVRFCoordinatorV2Plus.sol";
import "@chainlink/contracts/src/v0.8/vrf/dev/libraries/VRFV2PlusClient.sol";
import "./CasinoVault.sol";

/// @title Aviator — Crash-style game powered by Chainlink VRF v2.5
/// @dev Player picks a target multiplier. VRF determines crash point. Win if crash >= target.
contract Aviator is VRFConsumerBaseV2Plus {
    // ── Events ────────────────────────────────────────────────────────────────
    event BetPlaced(
        uint256 indexed requestId,
        address indexed player,
        uint32 targetBps,
        uint256 amount
    );
    event BetResolved(
        uint256 indexed requestId,
        address indexed player,
        uint32 crashBps,
        bool won,
        uint256 payout
    );

    // ── Constants ─────────────────────────────────────────────────────────────
    uint256 public constant HOUSE_EDGE_BPS = 150; // 1.5%
    uint256 public constant BPS = 10_000;
    uint256 public constant MIN_BET = 0.001 ether;
    uint256 public constant MAX_BET = 10 ether;
    uint32 public constant MIN_TARGET_BPS = 10_100; // 1.01x
    uint32 public constant MAX_TARGET_BPS = 500_000; // 50x

    // ── Chainlink VRF Config ──────────────────────────────────────────────────
    IVRFCoordinatorV2Plus private immutable coordinator;
    bytes32 public keyHash;
    uint256 public subscriptionId;
    uint16 public constant REQUEST_CONFIRMATIONS = 3;
    uint32 public constant CALLBACK_GAS_LIMIT = 200_000;
    uint32 public constant NUM_WORDS = 1;

    // ── State ─────────────────────────────────────────────────────────────────
    CasinoVault public vault;

    struct Bet {
        address player;
        uint32 targetMultiplierBps; // e.g. 20000 = 2.00x
        uint256 amount;
        bool resolved;
    }
    mapping(uint256 => Bet) public bets;

    // ── Constructor ───────────────────────────────────────────────────────────
    constructor(
        address vrfCoordinator,
        bytes32 _keyHash,
        uint256 _subscriptionId,
        address payable _vault
    ) VRFConsumerBaseV2Plus(vrfCoordinator) {
        coordinator = IVRFCoordinatorV2Plus(vrfCoordinator);
        keyHash = _keyHash;
        subscriptionId = _subscriptionId;
        vault = CasinoVault(_vault);
    }

    // ── Admin ─────────────────────────────────────────────────────────────────
    function setSubscriptionId(uint256 _subscriptionId) external onlyOwner {
        subscriptionId = _subscriptionId;
    }

    // ── Game Logic ────────────────────────────────────────────────────────────
    /// @notice Place a bet with a target multiplier.
    /// @param targetMultiplierBps e.g. 20000 = 2.00x, 35000 = 3.50x
    function placeBet(
        uint32 targetMultiplierBps
    ) external payable returns (uint256 requestId) {
        require(msg.value >= MIN_BET, "Aviator: bet too small");
        require(msg.value <= MAX_BET, "Aviator: bet too large");
        require(
            targetMultiplierBps >= MIN_TARGET_BPS,
            "Aviator: multiplier too low"
        );
        require(
            targetMultiplierBps <= MAX_TARGET_BPS,
            "Aviator: multiplier too high"
        );
        uint256 maxPayout = _potentialPayout(msg.value, targetMultiplierBps);
        require(
            address(vault).balance >= maxPayout,
            "Aviator: vault cannot cover payout"
        );

        vault.receiveBet{value: msg.value}(msg.sender, msg.value);

        requestId = coordinator.requestRandomWords(
            VRFV2PlusClient.RandomWordsRequest({
                keyHash: keyHash,
                subId: subscriptionId,
                requestConfirmations: REQUEST_CONFIRMATIONS,
                callbackGasLimit: CALLBACK_GAS_LIMIT,
                numWords: NUM_WORDS,
                extraArgs: VRFV2PlusClient._argsToBytes(
                    VRFV2PlusClient.ExtraArgsV1({nativePayment: false})
                )
            })
        );

        bets[requestId] = Bet({
            player: msg.sender,
            targetMultiplierBps: targetMultiplierBps,
            amount: msg.value,
            resolved: false
        });

        emit BetPlaced(requestId, msg.sender, targetMultiplierBps, msg.value);
    }

    /// @notice Chainlink VRF callback — determines crash point
    function fulfillRandomWords(
        uint256 requestId,
        uint256[] calldata randomWords
    ) internal override {
        Bet storage bet = bets[requestId];
        require(!bet.resolved, "Aviator: already resolved");
        bet.resolved = true;

        uint32 crashBps = _deriveCrash(randomWords[0]);
        bool won = crashBps >= bet.targetMultiplierBps;

        if (won) {
            uint256 pay = _potentialPayout(bet.amount, bet.targetMultiplierBps);
            vault.payout(payable(bet.player), pay);
            emit BetResolved(requestId, bet.player, crashBps, true, pay);
        } else {
            vault.recordLoss(bet.player, bet.amount);
            emit BetResolved(requestId, bet.player, crashBps, false, 0);
        }
    }

    // ── Helpers ───────────────────────────────────────────────────────────────
    /// @dev Map VRF random word to a crash multiplier between 1.00x and 50x (in BPS)
    function _deriveCrash(uint256 rand) internal pure returns (uint32) {
        // Use inverse transform: higher roll = higher crash. Heavy tail distribution.
        // roll ∈ [0, 9999]
        uint256 roll = rand % 10_000;
        if (roll == 0) return 10_000; // 1.00x instant crash (0.01% chance)

        // crash = 10000 / (1 - roll/10000) with house edge applied
        // Simplified: crash = 10_000 * 10_000 / (10_000 - roll)
        uint256 crash = (10_000 * 10_000) / (10_000 - roll);

        // Apply house edge: multiply by (1 - house_edge) so house always has advantage
        crash = (crash * (BPS - HOUSE_EDGE_BPS)) / BPS;

        // Floor at 1.00x, cap at 50x
        if (crash < 10_000) crash = 10_000;
        if (crash > MAX_TARGET_BPS) crash = MAX_TARGET_BPS;

        return uint32(crash);
    }

    function _potentialPayout(
        uint256 amount,
        uint32 targetBps
    ) internal pure returns (uint256) {
        // payout = amount * targetMultiplier * (1 - houseEdge)
        return (amount * targetBps * (BPS - HOUSE_EDGE_BPS)) / (BPS * BPS);
    }

    function potentialPayout(
        uint256 amount,
        uint32 targetBps
    ) external pure returns (uint256) {
        return _potentialPayout(amount, targetBps);
    }

}
