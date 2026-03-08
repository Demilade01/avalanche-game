// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@chainlink/contracts/src/v0.8/vrf/dev/VRFConsumerBaseV2Plus.sol";
import "@chainlink/contracts/src/v0.8/vrf/dev/interfaces/IVRFCoordinatorV2Plus.sol";
import "@chainlink/contracts/src/v0.8/vrf/dev/libraries/VRFV2PlusClient.sol";
import "./CasinoVault.sol";

/// @title Slots — 3-reel slot machine powered by Chainlink VRF v2.5
/// @dev Each reel has 10 symbols (0–9). Payouts based on matching combinations.
contract Slots is VRFConsumerBaseV2Plus {
    // ── Events ────────────────────────────────────────────────────────────────
    event BetPlaced(
        uint256 indexed requestId,
        address indexed player,
        uint256 amount
    );
    event BetResolved(
        uint256 indexed requestId,
        address indexed player,
        uint8[3] reels,
        uint256 payout
    );

    // ── Constants ─────────────────────────────────────────────────────────────
    uint256 public constant HOUSE_EDGE_BPS = 500; // 5% house edge (RTP 95%)
    uint256 public constant BPS = 10_000;
    uint256 public constant MIN_BET = 0.001 ether;
    uint256 public constant MAX_BET = 5 ether;

    // Payout multipliers in BPS (applied to bet amount)
    // Triple 7 (symbol 7): 50x
    // Triple same:          10x
    // Two same + wild (0):  5x
    // All different:        0x (loss)
    uint256 public constant PAYOUT_JACKPOT = 500_000; // 50x in BPS (50 * 10000)
    uint256 public constant PAYOUT_TRIPLE = 100_000; // 10x
    uint256 public constant PAYOUT_DOUBLE = 50_000; // 5x
    uint256 public constant PAYOUT_PAIR = 15_000; // 1.5x

    // ── Chainlink VRF Config ──────────────────────────────────────────────────
    IVRFCoordinatorV2Plus private immutable coordinator;
    bytes32 public keyHash;
    uint256 public subscriptionId;
    uint16 public constant REQUEST_CONFIRMATIONS = 3;
    uint32 public constant CALLBACK_GAS_LIMIT = 300_000;
    uint32 public constant NUM_WORDS = 3; // one per reel

    // ── State ─────────────────────────────────────────────────────────────────
    CasinoVault public vault;

    struct Bet {
        address player;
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

    // ── Game Logic ────────────────────────────────────────────────────────────
    function placeBet() external payable returns (uint256 requestId) {
        require(msg.value >= MIN_BET, "Slots: bet too small");
        require(msg.value <= MAX_BET, "Slots: bet too large");
        require(
            address(vault).balance >= (msg.value * PAYOUT_JACKPOT) / BPS,
            "Slots: vault cannot cover jackpot"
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
            amount: msg.value,
            resolved: false
        });
        emit BetPlaced(requestId, msg.sender, msg.value);
    }

    function fulfillRandomWords(
        uint256 requestId,
        uint256[] calldata randomWords
    ) internal override {
        Bet storage bet = bets[requestId];
        require(!bet.resolved, "Slots: already resolved");
        bet.resolved = true;

        uint8[3] memory reels = [
            uint8(randomWords[0] % 10),
            uint8(randomWords[1] % 10),
            uint8(randomWords[2] % 10)
        ];

        uint256 multiplierBps = _evaluateReels(reels);
        uint256 payout = 0;

        if (multiplierBps > 0) {
            payout =
                (bet.amount * multiplierBps * (BPS - HOUSE_EDGE_BPS)) /
                (BPS * BPS);
            vault.payout(payable(bet.player), payout);
        } else {
            vault.recordLoss(bet.player, bet.amount);
        }

        emit BetResolved(requestId, bet.player, reels, payout);
    }

    // ── Helpers ───────────────────────────────────────────────────────────────
    function _evaluateReels(
        uint8[3] memory reels
    ) internal pure returns (uint256) {
        // Jackpot: triple 7s
        if (reels[0] == 7 && reels[1] == 7 && reels[2] == 7)
            return PAYOUT_JACKPOT;
        // Triple same
        if (reels[0] == reels[1] && reels[1] == reels[2]) return PAYOUT_TRIPLE;
        // Wild (0) acts as joker for doubles
        bool r01 = reels[0] == reels[1] || reels[0] == 0 || reels[1] == 0;
        bool r12 = reels[1] == reels[2] || reels[1] == 0 || reels[2] == 0;
        bool r02 = reels[0] == reels[2] || reels[0] == 0 || reels[2] == 0;
        // Two-of-a-kind with wild
        if (
            (reels[0] == 0 || reels[1] == 0 || reels[2] == 0) &&
            (r01 || r12 || r02)
        ) return PAYOUT_DOUBLE;
        // Plain pair
        if (
            reels[0] == reels[1] || reels[1] == reels[2] || reels[0] == reels[2]
        ) return PAYOUT_PAIR;
        return 0;
    }
}