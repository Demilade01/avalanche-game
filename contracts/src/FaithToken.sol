// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/// @title FaithToken — ERC-20 earned via Church quests, boosts casino odds
contract FaithToken is ERC20, Ownable {

    mapping(address => bool) public minters;

    event MinterAdded(address indexed minter);
    event MinterRemoved(address indexed minter);

    modifier onlyMinter() {
        require(minters[msg.sender] || msg.sender == owner(), "FaithToken: not authorized minter");
        _;
    }

    constructor() ERC20("Faith", "FAITH") Ownable(msg.sender) {}

    function addMinter(address minter) external onlyOwner {
        minters[minter] = true;
        emit MinterAdded(minter);
    }

    function removeMinter(address minter) external onlyOwner {
        minters[minter] = false;
        emit MinterRemoved(minter);
    }

    /// @notice Mint FAITH to a player (called by ProphecyQuests on quest completion)
    function mint(address to, uint256 amount) external onlyMinter {
        _mint(to, amount);
    }

    /// @notice Burn FAITH (called by casino to spend FAITH for boosts)
    function burn(address from, uint256 amount) external onlyMinter {
        _burn(from, amount);
    }
}
