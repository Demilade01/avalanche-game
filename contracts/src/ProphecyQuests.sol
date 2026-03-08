// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./FaithToken.sol";

/// @title ProphecyQuests — The Church quest system
/// @dev Projects create quest campaigns with AVAX reward pools.
///      Players complete quests to earn AVAX + FAITH tokens.
///      Quest completion is verified by the quest creator (off-chain oracle pattern).
contract ProphecyQuests is Ownable, ReentrancyGuard {

    // ── Events ────────────────────────────────────────────────────────────────
    event CampaignCreated(uint256 indexed id, address indexed creator, string title, uint256 rewardPool, uint256 maxParticipants);
    event QuestJoined(uint256 indexed campaignId, address indexed player);
    event QuestCompleted(uint256 indexed campaignId, address indexed player, uint256 avaxReward, uint256 faithReward);
    event CampaignCancelled(uint256 indexed campaignId);

    // ── Quest Types ────────────────────────────────────────────────────────────
    // 0 = Social (follow/retweet), 1 = Technical (test protocol),
    // 2 = Creative (content), 3 = Community (join Discord), 4 = Custom
    uint8 public constant QUEST_SOCIAL    = 0;
    uint8 public constant QUEST_TECHNICAL = 1;
    uint8 public constant QUEST_CREATIVE  = 2;
    uint8 public constant QUEST_COMMUNITY = 3;
    uint8 public constant QUEST_CUSTOM    = 4;

    // ── Constants ─────────────────────────────────────────────────────────────
    uint256 public constant PLATFORM_FEE_BPS = 200; // 2% platform fee
    uint256 public constant BPS              = 10_000;
    uint256 public constant FAITH_PER_QUEST  = 100 ether; // 100 FAITH per completion (scaled)

    // ── State ─────────────────────────────────────────────────────────────────
    FaithToken public faithToken;
    uint256 public campaignCount;

    struct Campaign {
        address creator;
        string  title;
        string  description;
        uint8   questType;
        uint256 rewardPool;       // AVAX in wei
        uint256 rewardPerPlayer;  // AVAX paid per completion
        uint256 maxParticipants;
        uint256 participantCount;
        uint256 startTime;
        uint256 endTime;
        bool    active;
    }
    mapping(uint256 => Campaign) public campaigns;

    struct Participation {
        bool joined;
        bool completed;
        uint256 completedAt;
    }
    // campaignId => player => participation
    mapping(uint256 => mapping(address => Participation)) public participations;

    // campaignId => list of participants
    mapping(uint256 => address[]) public participantList;

    // ── Constructor ───────────────────────────────────────────────────────────
    constructor(address _faithToken) Ownable(msg.sender) {
        faithToken = FaithToken(_faithToken);
    }

    // ── Quest Creator API ─────────────────────────────────────────────────────
    /// @notice Create a new quest campaign. Send AVAX to fund the reward pool.
    function createCampaign(
        string calldata title,
        string calldata description,
        uint8           questType,
        uint256         maxParticipants,
        uint256         durationSeconds
    ) external payable returns (uint256 campaignId) {
        require(msg.value > 0, "ProphecyQuests: no reward pool");
        require(maxParticipants > 0, "ProphecyQuests: zero participants");
        require(questType <= QUEST_CUSTOM, "ProphecyQuests: invalid quest type");
        require(durationSeconds >= 1 hours, "ProphecyQuests: duration too short");

        // Deduct platform fee
        uint256 fee = (msg.value * PLATFORM_FEE_BPS) / BPS;
        uint256 pool = msg.value - fee;
        uint256 rewardPerPlayer = pool / maxParticipants;
        require(rewardPerPlayer > 0, "ProphecyQuests: reward too small");

        // Send fee to owner
        (bool ok,) = payable(owner()).call{value: fee}("");
        require(ok, "ProphecyQuests: fee transfer failed");

        campaignId = campaignCount++;
        campaigns[campaignId] = Campaign({
            creator:          msg.sender,
            title:            title,
            description:      description,
            questType:        questType,
            rewardPool:       pool,
            rewardPerPlayer:  rewardPerPlayer,
            maxParticipants:  maxParticipants,
            participantCount: 0,
            startTime:        block.timestamp,
            endTime:          block.timestamp + durationSeconds,
            active:           true
        });

        emit CampaignCreated(campaignId, msg.sender, title, pool, maxParticipants);
    }

    /// @notice Creator cancels an active campaign and reclaims remaining pool
    function cancelCampaign(uint256 campaignId) external nonReentrant {
        Campaign storage c = campaigns[campaignId];
        require(c.creator == msg.sender, "ProphecyQuests: not creator");
        require(c.active, "ProphecyQuests: not active");
        c.active = false;

        uint256 remaining = c.rewardPool - (c.participantCount * c.rewardPerPlayer);
        if (remaining > 0) {
            (bool ok,) = payable(msg.sender).call{value: remaining}("");
            require(ok, "ProphecyQuests: refund failed");
        }
        emit CampaignCancelled(campaignId);
    }

    // ── Player API ─────────────────────────────────────────────────────────────
    /// @notice Player joins a quest campaign
    function joinQuest(uint256 campaignId) external {
        Campaign storage c = campaigns[campaignId];
        require(c.active, "ProphecyQuests: not active");
        require(block.timestamp < c.endTime, "ProphecyQuests: campaign ended");
        require(c.participantCount < c.maxParticipants, "ProphecyQuests: full");
        require(!participations[campaignId][msg.sender].joined, "ProphecyQuests: already joined");

        participations[campaignId][msg.sender].joined = true;
        participantList[campaignId].push(msg.sender);
        c.participantCount++;

        emit QuestJoined(campaignId, msg.sender);
    }

    /// @notice Creator (or platform owner) marks a player as having completed the quest
    function completeQuest(uint256 campaignId, address player) external nonReentrant {
        Campaign storage c = campaigns[campaignId];
        require(
            msg.sender == c.creator || msg.sender == owner(),
            "ProphecyQuests: not authorized"
        );
        require(c.active, "ProphecyQuests: not active");
        Participation storage p = participations[campaignId][player];
        require(p.joined, "ProphecyQuests: player not joined");
        require(!p.completed, "ProphecyQuests: already completed");

        p.completed    = true;
        p.completedAt  = block.timestamp;

        // Pay AVAX reward
        uint256 avaxReward = c.rewardPerPlayer;
        (bool ok,) = payable(player).call{value: avaxReward}("");
        require(ok, "ProphecyQuests: payout failed");

        // Mint FAITH tokens
        faithToken.mint(player, FAITH_PER_QUEST);

        emit QuestCompleted(campaignId, player, avaxReward, FAITH_PER_QUEST);
    }

    // ── Views ─────────────────────────────────────────────────────────────────
    function getCampaign(uint256 campaignId) external view returns (Campaign memory) {
        return campaigns[campaignId];
    }

    function getParticipation(uint256 campaignId, address player) external view returns (Participation memory) {
        return participations[campaignId][player];
    }

    function getParticipants(uint256 campaignId) external view returns (address[] memory) {
        return participantList[campaignId];
    }

    receive() external payable {}
}
