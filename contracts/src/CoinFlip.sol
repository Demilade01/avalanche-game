// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@chainlink/contracts/src/v0.8/vrf/dev/VRFConsumerBaseV2Plus.sol";
import "@chainlink/contracts/src/v0.8/vrf/dev/interfaces/IVRFCoordinatorV2Plus.sol";
import "@chainlink/contracts/src/v0.8/vrf/dev/libraries/VRFV2PlusClient.sol";
import "./CasinoVault.sol";

/// @title CoinFlip — Provably fair coin flip using Chainlink VRF v2.5
/// @dev Ownership is provided by ConfirmedOwner inside VRFConsumerBaseV2Plus.
contract CoinFlip is VRFConsumerBaseV2Plus {

    // ── Events ────────────────────────────────────────────────────────────────
    event BetPlaced(uint256 indexed requestId, address indexed player, uint8 choice, uint256 amount);
    event BetResolved(uint256 indexed requestId, address indexed player, uint8 result, bool won, uint256 payout);

    // ── Constants ─────────────────────────────────────────────────────────────
    uint256 public constant HOUSE_EDGE_BPS = 200; // 2%
    uint256 public constant BPS = 10_000;
    uint256 public constant MIN_BET = 0.001 ether; // 0.001 AVAX
    uint256 public constant MAX_BET = 10 ether;    // 10 AVAX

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
        uint8 choice;   // 0 = Heads, 1 = Tails
        uint256 amount;
        bool resolved;
    }
    mapping(uint256 => Bet) public bets; // requestId → Bet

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

    function setKeyHash(bytes32 _keyHash) external onlyOwner {
        keyHash = _keyHash;
    }

    // ── Game Logic ────────────────────────────────────────────────────────────
    /// @notice Player places a bet. Sends AVAX to vault and requests VRF randomness.
    /// @param choice 0 = Heads, 1 = Tails
    function placeBet(uint8 choice) external payable returns (uint256 requestId) {
        require(msg.value >= MIN_BET, "CoinFlip: bet too small");
        require(msg.value <= MAX_BET, "CoinFlip: bet too large");
        require(choice == 0 || choice == 1, "CoinFlip: invalid choice");
        require(
            address(vault).balance >= _potentialPayout(msg.value),
            "CoinFlip: vault cannot cover payout"
        );

        // Forward bet to vault
        vault.receiveBet{value: msg.value}(msg.sender, msg.value);

        // Request randomness from Chainlink VRF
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
            choice: choice,
            amount: msg.value,
            resolved: false
        });

        emit BetPlaced(requestId, msg.sender, choice, msg.value);
    }

    /// @notice Chainlink VRF callback — resolves the bet
    function fulfillRandomWords(uint256 requestId, uint256[] calldata randomWords) internal override {
        Bet storage bet = bets[requestId];
        require(!bet.resolved, "CoinFlip: already resolved");
        bet.resolved = true;

        uint8 result = uint8(randomWords[0] % 2); // 0 or 1
        bool won = result == bet.choice;

        if (won) {
            uint256 payout = _potentialPayout(bet.amount);
            vault.payout(payable(bet.player), payout);
        } else {
            vault.recordLoss(bet.player, bet.amount);
        }

        emit BetResolved(requestId, bet.player, result, won, won ? _potentialPayout(bet.amount) : 0);
    }

    // ── Helpers ───────────────────────────────────────────────────────────────
    function _potentialPayout(uint256 amount) internal pure returns (uint256) {
        // 2x payout minus house edge: amount * 2 * (10000 - 200) / 10000
        return (amount * 2 * (BPS - HOUSE_EDGE_BPS)) / BPS;
    }

    function potentialPayout(uint256 amount) external pure returns (uint256) {
        return _potentialPayout(amount);
    }
}
