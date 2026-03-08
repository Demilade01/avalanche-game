// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title LiquidityPool — AVAX liquidity pool for the Casino house bank
/// @dev LPs deposit AVAX and receive LP tokens. House edge profits are shared
///      back to staked LPs proportionally. Time-locked staking earns multipliers.
contract LiquidityPool is ERC20, Ownable, ReentrancyGuard {

    // ── Events ────────────────────────────────────────────────────────────────
    event Deposited(address indexed lp, uint256 avaxAmount, uint256 lpTokensMinted);
    event Withdrawn(address indexed lp, uint256 lpTokensBurned, uint256 avaxAmount);
    event Staked(address indexed lp, uint256 amount, uint8 period);
    event Unstaked(address indexed lp, uint256 amount, uint256 reward);
    event ProfitDistributed(uint256 amount);

    // ── Staking Periods ───────────────────────────────────────────────────────
    uint256 public constant PERIOD_30D  = 30 days;
    uint256 public constant PERIOD_90D  = 90 days;
    uint256 public constant PERIOD_180D = 180 days;
    uint256 public constant PERIOD_365D = 365 days;

    // Reward multipliers in BPS (10000 = 1x)
    uint256 public constant MULT_30D  = 10_000; // 1x base
    uint256 public constant MULT_90D  = 15_000; // 1.5x
    uint256 public constant MULT_180D = 20_000; // 2x
    uint256 public constant MULT_365D = 30_000; // 3x
    uint256 public constant BPS       = 10_000;

    // ── State ─────────────────────────────────────────────────────────────────
    struct StakeInfo {
        uint256 amount;        // LP tokens staked
        uint256 startTime;
        uint256 endTime;
        uint8   periodIndex;   // 0=30d, 1=90d, 2=180d, 3=365d
        uint256 rewardDebt;    // accumulated rewards at stake time
    }
    mapping(address => StakeInfo) public stakes;

    uint256 public totalStaked;
    uint256 public cumulativeRewardsPerToken; // scaled by 1e18
    uint256 public totalLiquidity;

    // Authorized casino contracts that can call distributeProfits
    mapping(address => bool) public authorizedCasinos;

    // ── LP → AVAX Exchange ────────────────────────────────────────────────────
    // 1 LP token always represents a pro-rata share of the pool.
    // We start with 1 AVAX = 1e18 LP tokens (1:1).

    // ── Constructor ───────────────────────────────────────────────────────────
    constructor() ERC20("CnC LP Token", "CnC-LP") Ownable(msg.sender) {}

    // ── Admin ─────────────────────────────────────────────────────────────────
    function authorizeCasino(address casino) external onlyOwner {
        authorizedCasinos[casino] = true;
    }

    function revokeCasino(address casino) external onlyOwner {
        authorizedCasinos[casino] = false;
    }

    // ── Deposit / Withdraw ────────────────────────────────────────────────────
    /// @notice Deposit AVAX, receive LP tokens at current rate
    function deposit() external payable nonReentrant {
        require(msg.value > 0, "LiquidityPool: zero deposit");
        uint256 lpAmount;
        if (totalSupply() == 0 || totalLiquidity == 0) {
            lpAmount = msg.value; // Initial 1:1
        } else {
            // LP tokens = deposit * totalSupply / totalLiquidity
            lpAmount = (msg.value * totalSupply()) / totalLiquidity;
        }
        totalLiquidity += msg.value;
        _mint(msg.sender, lpAmount);
        emit Deposited(msg.sender, msg.value, lpAmount);
    }

    /// @notice Burn LP tokens, receive back proportional AVAX
    function withdraw(uint256 lpAmount) external nonReentrant {
        require(lpAmount > 0, "LiquidityPool: zero amount");
        require(balanceOf(msg.sender) >= lpAmount, "LiquidityPool: insufficient LP balance");
        // unstaked share; check no stake lock
        require(stakes[msg.sender].amount == 0 || stakes[msg.sender].endTime <= block.timestamp,
            "LiquidityPool: tokens are staked");

        uint256 avaxAmount = (lpAmount * totalLiquidity) / totalSupply();
        totalLiquidity -= avaxAmount;
        _burn(msg.sender, lpAmount);

        (bool ok,) = payable(msg.sender).call{value: avaxAmount}("");
        require(ok, "LiquidityPool: transfer failed");
        emit Withdrawn(msg.sender, lpAmount, avaxAmount);
    }

    // ── Staking ───────────────────────────────────────────────────────────────
    /// @notice Stake LP tokens to earn a share of casino profits
    /// @param amount LP token amount
    /// @param periodIndex 0=30d 1=90d 2=180d 3=365d
    function stake(uint256 amount, uint8 periodIndex) external nonReentrant {
        require(amount > 0, "LiquidityPool: zero stake");
        require(periodIndex <= 3, "LiquidityPool: invalid period");
        require(balanceOf(msg.sender) >= amount, "LiquidityPool: insufficient balance");
        require(stakes[msg.sender].amount == 0, "LiquidityPool: already staking");

        _transfer(msg.sender, address(this), amount);

        uint256 duration = _periodDuration(periodIndex);
        stakes[msg.sender] = StakeInfo({
            amount:      amount,
            startTime:   block.timestamp,
            endTime:     block.timestamp + duration,
            periodIndex: periodIndex,
            rewardDebt:  cumulativeRewardsPerToken
        });
        totalStaked += amount;
        emit Staked(msg.sender, amount, periodIndex);
    }

    /// @notice Unstake LP tokens and claim accumulated rewards
    function unstake() external nonReentrant {
        StakeInfo storage s = stakes[msg.sender];
        require(s.amount > 0, "LiquidityPool: not staking");
        require(block.timestamp >= s.endTime, "LiquidityPool: lock period not over");

        uint256 pending = _pendingReward(msg.sender);
        uint256 amount  = s.amount;
        totalStaked -= amount;
        delete stakes[msg.sender];

        _transfer(address(this), msg.sender, amount);

        if (pending > 0 && address(this).balance >= pending) {
            (bool ok,) = payable(msg.sender).call{value: pending}("");
            require(ok, "LiquidityPool: reward transfer failed");
        }
        emit Unstaked(msg.sender, amount, pending);
    }

    // ── Profit Distribution ───────────────────────────────────────────────────
    /// @notice Called by casino vault to share house profits with LPs
    function distributeProfits() external payable {
        require(authorizedCasinos[msg.sender] || msg.sender == owner(), "LiquidityPool: not authorized");
        require(msg.value > 0, "LiquidityPool: no profit");
        if (totalStaked > 0) {
            cumulativeRewardsPerToken += (msg.value * 1e18) / totalStaked;
        }
        totalLiquidity += msg.value;
        emit ProfitDistributed(msg.value);
    }

    // ── Views ─────────────────────────────────────────────────────────────────
    function pendingReward(address lp) external view returns (uint256) {
        return _pendingReward(lp);
    }

    function avaxPerLpToken() external view returns (uint256) {
        if (totalSupply() == 0) return 1e18;
        return (totalLiquidity * 1e18) / totalSupply();
    }

    // ── Internals ─────────────────────────────────────────────────────────────
    function _pendingReward(address lp) internal view returns (uint256) {
        StakeInfo storage s = stakes[lp];
        if (s.amount == 0) return 0;
        uint256 mult = _periodMultiplier(s.periodIndex);
        uint256 baseReward = (s.amount * (cumulativeRewardsPerToken - s.rewardDebt)) / 1e18;
        return (baseReward * mult) / BPS;
    }

    function _periodDuration(uint8 idx) internal pure returns (uint256) {
        if (idx == 0) return PERIOD_30D;
        if (idx == 1) return PERIOD_90D;
        if (idx == 2) return PERIOD_180D;
        return PERIOD_365D;
    }

    function _periodMultiplier(uint8 idx) internal pure returns (uint256) {
        if (idx == 0) return MULT_30D;
        if (idx == 1) return MULT_90D;
        if (idx == 2) return MULT_180D;
        return MULT_365D;
    }

    receive() external payable {}
}
