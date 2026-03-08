// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title CasinoVault — Holds AVAX bets, tracks player stats, manages house balance
contract CasinoVault is Ownable, ReentrancyGuard {

    // ── Events ─────────────────────────────────────────────────────────────
    event FundsDeposited(address indexed sender, uint256 amount);
    event FundsWithdrawn(address indexed to, uint256 amount);
    event GameAuthorized(address indexed game);
    event GameRevoked(address indexed game);
    event PlayerStatsUpdated(address indexed player, bool won, uint256 amount);

    // ── State ───────────────────────────────────────────────────────────────
    mapping(address => bool) public authorizedGames;

    struct PlayerStats {
        uint256 totalBets;
        uint256 totalWins;
        uint256 totalLosses;
        uint256 totalVolume; // in wei
        uint256 gamesPlayed;
        uint256 loyaltyPoints;
    }
    mapping(address => PlayerStats) public playerStats;

    uint256 public totalGamesPlayed;
    uint256 public totalVolume;
    uint256 public houseProfit;

    // ── Modifiers ────────────────────────────────────────────────────────────
    modifier onlyGame() {
        require(authorizedGames[msg.sender], "CasinoVault: caller is not authorized game");
        _;
    }

    // ── Constructor ──────────────────────────────────────────────────────────
    constructor() Ownable(msg.sender) {}

    // ── Admin ─────────────────────────────────────────────────────────────────
    function authorizeGame(address game) external onlyOwner {
        authorizedGames[game] = true;
        emit GameAuthorized(game);
    }

    function revokeGame(address game) external onlyOwner {
        authorizedGames[game] = false;
        emit GameRevoked(game);
    }

    /// @notice Owner deposits AVAX into vault as initial liquidity
    function depositLiquidity() external payable onlyOwner {
        emit FundsDeposited(msg.sender, msg.value);
    }

    /// @notice Owner can withdraw vault profits
    function withdraw(uint256 amount) external onlyOwner nonReentrant {
        require(address(this).balance >= amount, "CasinoVault: insufficient balance");
        (bool ok,) = payable(owner()).call{value: amount}("");
        require(ok, "CasinoVault: transfer failed");
        emit FundsWithdrawn(owner(), amount);
    }

    // ── Game Interface ────────────────────────────────────────────────────────
    /// @notice Called by authorized game contracts to accept player bets
    function receiveBet(address player, uint256 amount) external payable onlyGame {
        require(msg.value == amount, "CasinoVault: value mismatch");
        playerStats[player].totalVolume += amount;
        playerStats[player].gamesPlayed += 1;
        totalVolume += amount;
        totalGamesPlayed += 1;
    }

    /// @notice Called by authorized game contracts to pay out winners
    function payout(address payable player, uint256 amount) external onlyGame nonReentrant {
        require(address(this).balance >= amount, "CasinoVault: insufficient funds for payout");
        playerStats[player].totalWins += 1;
        playerStats[player].loyaltyPoints += amount / 1e15; // 1 point per 0.001 AVAX won
        (bool ok,) = player.call{value: amount}("");
        require(ok, "CasinoVault: payout failed");
        emit PlayerStatsUpdated(player, true, amount);
    }

    /// @notice Called by game contracts when the house wins a bet
    function recordLoss(address player, uint256 amount) external onlyGame {
        playerStats[player].totalLosses += 1;
        houseProfit += amount;
        emit PlayerStatsUpdated(player, false, amount);
    }

    // ── Views ─────────────────────────────────────────────────────────────────
    function vaultBalance() external view returns (uint256) {
        return address(this).balance;
    }

    function getPlayerStats(address player) external view returns (PlayerStats memory) {
        return playerStats[player];
    }

    receive() external payable {
        emit FundsDeposited(msg.sender, msg.value);
    }
}
