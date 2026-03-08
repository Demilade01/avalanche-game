// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@chainlink/contracts/src/v0.8/vrf/dev/VRFConsumerBaseV2Plus.sol";
import "@chainlink/contracts/src/v0.8/vrf/dev/interfaces/IVRFCoordinatorV2Plus.sol";
import "@chainlink/contracts/src/v0.8/vrf/dev/libraries/VRFV2PlusClient.sol";
import "./CasinoVault.sol";

/// @title Roulette — European roulette (0–36) powered by Chainlink VRF v2.5
/// @dev Ownership is provided by ConfirmedOwner inside VRFConsumerBaseV2Plus.
contract Roulette is VRFConsumerBaseV2Plus {

    // ── Events ────────────────────────────────────────────────────────────────
    event BetPlaced(uint256 indexed requestId, address indexed player, uint8 betType, uint8 choice, uint256 amount);
    event BetResolved(uint256 indexed requestId, address indexed player, uint8 result, bool won, uint256 payout);

    // ── Bet Types ─────────────────────────────────────────────────────────────
    // 0 = Straight  (number 0-36, pays 35x)
    // 1 = Red/Black (0=Black, 1=Red, pays 1x)
    // 2 = Odd/Even  (0=Even, 1=Odd, pays 1x)
    // 3 = Dozen     (0=1-12, 1=13-24, 2=25-36, pays 2x)
    // 4 = Half      (0=1-18, 1=19-36, pays 1x)

    uint8 public constant BET_STRAIGHT   = 0;
    uint8 public constant BET_RED_BLACK  = 1;
    uint8 public constant BET_ODD_EVEN   = 2;
    uint8 public constant BET_DOZEN      = 3;
    uint8 public constant BET_HALF       = 4;

    // Red numbers in European roulette
    uint256 private constant RED_MASK =
        (1 << 1)  | (1 << 3)  | (1 << 5)  | (1 << 7)  | (1 << 9)  |
        (1 << 12) | (1 << 14) | (1 << 16) | (1 << 18) |
        (1 << 19) | (1 << 21) | (1 << 23) | (1 << 25) | (1 << 27) |
        (1 << 30) | (1 << 32) | (1 << 34) | (1 << 36);

    // ── Constants ─────────────────────────────────────────────────────────────
    uint256 public constant HOUSE_EDGE_BPS = 270; // ~2.7% (European roulette RTP 97.3%)
    uint256 public constant BPS            = 10_000;
    uint256 public constant MIN_BET        = 0.001 ether;
    uint256 public constant MAX_BET        = 5 ether;

    // ── Chainlink VRF Config ──────────────────────────────────────────────────
    IVRFCoordinatorV2Plus private immutable coordinator;
    bytes32 public keyHash;
    uint256 public subscriptionId;
    uint16  public constant REQUEST_CONFIRMATIONS = 3;
    uint32  public constant CALLBACK_GAS_LIMIT    = 250_000;
    uint32  public constant NUM_WORDS             = 1;

    // ── State ─────────────────────────────────────────────────────────────────
    CasinoVault public vault;

    struct Bet {
        address player;
        uint8   betType;
        uint8   choice;
        uint256 amount;
        bool    resolved;
    }
    mapping(uint256 => Bet) public bets;

    // ── Constructor ───────────────────────────────────────────────────────────
    constructor(
        address vrfCoordinator,
        bytes32 _keyHash,
        uint256 _subscriptionId,
        address payable _vault
    ) VRFConsumerBaseV2Plus(vrfCoordinator) {
        coordinator    = IVRFCoordinatorV2Plus(vrfCoordinator);
        keyHash        = _keyHash;
        subscriptionId = _subscriptionId;
        vault          = CasinoVault(_vault);
    }

    // ── Game Logic ────────────────────────────────────────────────────────────
    function placeBet(uint8 betType, uint8 choice) external payable returns (uint256 requestId) {
        require(msg.value >= MIN_BET, "Roulette: bet too small");
        require(msg.value <= MAX_BET, "Roulette: bet too large");
        _validateBet(betType, choice);

        uint256 maxPayout = _calculatePotentialPayout(betType, msg.value);
        require(address(vault).balance >= maxPayout, "Roulette: vault cannot cover payout");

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
            player:   msg.sender,
            betType:  betType,
            choice:   choice,
            amount:   msg.value,
            resolved: false
        });

        emit BetPlaced(requestId, msg.sender, betType, choice, msg.value);
    }

    function fulfillRandomWords(uint256 requestId, uint256[] calldata randomWords) internal override {
        Bet storage bet = bets[requestId];
        require(!bet.resolved, "Roulette: already resolved");
        bet.resolved = true;

        uint8 result = uint8(randomWords[0] % 37); // 0–36
        bool won = _evaluateBet(bet.betType, bet.choice, result);

        if (won) {
            uint256 pay = _calculatePotentialPayout(bet.betType, bet.amount);
            vault.payout(payable(bet.player), pay);
            emit BetResolved(requestId, bet.player, result, true, pay);
        } else {
            vault.recordLoss(bet.player, bet.amount);
            emit BetResolved(requestId, bet.player, result, false, 0);
        }
    }

    // ── Helpers ───────────────────────────────────────────────────────────────
    function _validateBet(uint8 betType, uint8 choice) internal pure {
        if (betType == BET_STRAIGHT)  require(choice <= 36, "Roulette: invalid number");
        else if (betType == BET_RED_BLACK) require(choice <= 1, "Roulette: 0=black 1=red");
        else if (betType == BET_ODD_EVEN)  require(choice <= 1, "Roulette: 0=even 1=odd");
        else if (betType == BET_DOZEN)     require(choice <= 2, "Roulette: 0-2 dozen");
        else if (betType == BET_HALF)      require(choice <= 1, "Roulette: 0=low 1=high");
        else revert("Roulette: unknown bet type");
    }

    function _evaluateBet(uint8 betType, uint8 choice, uint8 result) internal pure returns (bool) {
        if (betType == BET_STRAIGHT)  return result == choice;
        if (result == 0) return false; // 0 loses all outside bets
        if (betType == BET_RED_BLACK) return choice == 1 ? (RED_MASK >> result) & 1 == 1 : (RED_MASK >> result) & 1 == 0;
        if (betType == BET_ODD_EVEN)  return choice == 1 ? result % 2 == 1 : result % 2 == 0;
        if (betType == BET_DOZEN)     return result >= choice * 12 + 1 && result <= (choice + 1) * 12;
        if (betType == BET_HALF)      return choice == 0 ? result >= 1 && result <= 18 : result >= 19;
        return false;
    }

    function _calculatePotentialPayout(uint8 betType, uint256 amount) internal pure returns (uint256) {
        uint256 multiplierBps;
        if (betType == BET_STRAIGHT)       multiplierBps = 35 * BPS; // 35x
        else if (betType == BET_RED_BLACK) multiplierBps = 1 * BPS;   // 1x
        else if (betType == BET_ODD_EVEN)  multiplierBps = 1 * BPS;
        else if (betType == BET_DOZEN)     multiplierBps = 2 * BPS;   // 2x
        else if (betType == BET_HALF)      multiplierBps = 1 * BPS;
        else multiplierBps = BPS;

        // net payout = amount * multiplier (original stake returned + winnings - house edge)
        return (amount * multiplierBps * (BPS - HOUSE_EDGE_BPS)) / (BPS * BPS) + amount;
    }
}
