// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@chainlink/contracts/src/v0.8/vrf/dev/VRFConsumerBaseV2Plus.sol";
import "@chainlink/contracts/src/v0.8/vrf/dev/interfaces/IVRFCoordinatorV2Plus.sol";
import "@chainlink/contracts/src/v0.8/vrf/dev/libraries/VRFV2PlusClient.sol";

/// @dev Mock VRF Coordinator for testing — immediately fulfills randomness requests
contract MockVRFCoordinator is IVRFCoordinatorV2Plus {
    uint256 private _nextRequestId = 1;
    uint256 private _fixedWord;

    constructor(uint256 fixedRandomWord) {
        _fixedWord = fixedRandomWord;
    }

    function setFixedWord(uint256 word) external {
        _fixedWord = word;
    }

    function requestRandomWords(VRFV2PlusClient.RandomWordsRequest calldata req)
        external
        override
        returns (uint256 requestId)
    {
        requestId = _nextRequestId++;
        uint256[] memory words = new uint256[](req.numWords);
        for (uint32 i = 0; i < req.numWords; i++) {
            words[i] = uint256(keccak256(abi.encodePacked(_fixedWord, i)));
        }
        VRFConsumerBaseV2Plus(msg.sender).rawFulfillRandomWords(requestId, words);
    }

    // ── Stub implementations (unused in tests) ─────────────────────────────
    function addConsumer(uint256, address) external override {}
    function removeConsumer(uint256, address) external override {}
    function cancelSubscription(uint256, address) external override {}
    function getSubscription(uint256) external pure override returns (
        uint96 balance, uint96 nativeBalance, uint64 reqCount, address owner, address[] memory consumers
    ) { return (0, 0, 0, address(0), new address[](0)); }
    function createSubscription() external pure override returns (uint256) { return 0; }
    function fundSubscriptionWithNative(uint256) external payable override {}
    function pendingRequestExists(uint256) external pure override returns (bool) { return false; }
    function getActiveSubscriptionIds(uint256, uint256) external pure override returns (uint256[] memory) { return new uint256[](0); }
    function requestSubscriptionOwnerTransfer(uint256, address) external override {}
    function acceptSubscriptionOwnerTransfer(uint256) external override {}
}
