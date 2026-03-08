/// <reference types="mocha" />
import { expect } from "chai";
import { ethers } from "hardhat";

// ── Fixture ──────────────────────────────────────────────────────────────────
async function deployFixture() {
  const [owner, player, lp1, creator] = await ethers.getSigners();

  // Deploy CasinoVault
  const CasinoVault = await ethers.getContractFactory("CasinoVault");
  const vault = await CasinoVault.deploy();
  await vault.waitForDeployment();
  const vaultAddr = await vault.getAddress();

  // Seed vault with 5 AVAX
  await vault.depositLiquidity({ value: ethers.parseEther("5") });

  // Mock VRF Coordinator — fixed word = 0
  const MockVRF = await ethers.getContractFactory("MockVRFCoordinator");
  const mockVRF = await MockVRF.deploy(0n);
  await mockVRF.waitForDeployment();
  const vrfAddr = await mockVRF.getAddress();

  const KEYHASH = "0x" + "ab".repeat(32);
  const SUB_ID = 1n;

  // Deploy CoinFlip
  const CoinFlip = await ethers.getContractFactory("CoinFlip");
  const coinFlip = await CoinFlip.deploy(vrfAddr, KEYHASH, SUB_ID, vaultAddr);
  await coinFlip.waitForDeployment();
  const coinFlipAddr = await coinFlip.getAddress();
  await vault.authorizeGame(coinFlipAddr);

  // Deploy Aviator
  const Aviator = await ethers.getContractFactory("Aviator");
  const aviator = await Aviator.deploy(vrfAddr, KEYHASH, SUB_ID, vaultAddr);
  await aviator.waitForDeployment();
  const aviatorAddr = await aviator.getAddress();
  await vault.authorizeGame(aviatorAddr);

  // Deploy Roulette
  const Roulette = await ethers.getContractFactory("Roulette");
  const roulette = await Roulette.deploy(vrfAddr, KEYHASH, SUB_ID, vaultAddr);
  await roulette.waitForDeployment();
  const rouletteAddr = await roulette.getAddress();
  await vault.authorizeGame(rouletteAddr);

  // Deploy FaithToken + ProphecyQuests
  const FaithToken = await ethers.getContractFactory("FaithToken");
  const faithToken = await FaithToken.deploy();
  await faithToken.waitForDeployment();

  const ProphecyQuests = await ethers.getContractFactory("ProphecyQuests");
  const quests = await ProphecyQuests.deploy(await faithToken.getAddress());
  await quests.waitForDeployment();
  await faithToken.addMinter(await quests.getAddress());

  // Deploy LiquidityPool
  const LiquidityPool = await ethers.getContractFactory("LiquidityPool");
  const liquidityPool = await LiquidityPool.deploy();
  await liquidityPool.waitForDeployment();

  return { owner, player, lp1, creator, vault, mockVRF, coinFlip, aviator, roulette, faithToken, quests, liquidityPool, vaultAddr, coinFlipAddr, aviatorAddr, rouletteAddr };
}

// ─────────────────────────────────────────────────────────────────────────────
describe("CasinoVault", () => {
  it("should accept liquidity deposits from owner", async () => {
    const { vault } = await deployFixture();
    expect(await vault.vaultBalance()).to.be.gt(0n);
  });

  it("should authorize and revoke game contracts", async () => {
    const { vault } = await deployFixture();
    const dummy = ethers.Wallet.createRandom().address;
    await vault.authorizeGame(dummy);
    expect(await vault.authorizedGames(dummy)).to.be.true;
    await vault.revokeGame(dummy);
    expect(await vault.authorizedGames(dummy)).to.be.false;
  });

  it("should reject non-owner withdraw", async () => {
    const { vault, player } = await deployFixture();
    await expect(vault.connect(player).withdraw(1n)).to.be.reverted;
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe("CoinFlip", () => {
  it("should reject bet below minimum", async () => {
    const { coinFlip, player } = await deployFixture();
    await expect(
      coinFlip.connect(player).placeBet(0, { value: ethers.parseEther("0.0001") })
    ).to.be.revertedWith("CoinFlip: bet too small");
  });

  it("should reject invalid choice", async () => {
    const { coinFlip, player } = await deployFixture();
    await expect(
      coinFlip.connect(player).placeBet(2, { value: ethers.parseEther("0.01") })
    ).to.be.revertedWith("CoinFlip: invalid choice");
  });

  it("should place bet and emit BetPlaced event", async () => {
    const { coinFlip, player } = await deployFixture();
    await expect(
      coinFlip.connect(player).placeBet(0, { value: ethers.parseEther("0.01") })
    ).to.emit(coinFlip, "BetPlaced");
  });

  it("should emit BetResolved after VRF fulfillment (mock sync)", async () => {
    const { coinFlip, player } = await deployFixture();
    // Mock VRF fulfills synchronously in the same tx
    const tx = await coinFlip.connect(player).placeBet(0, { value: ethers.parseEther("0.01") });
    const receipt = await tx.wait();
    const iface = coinFlip.interface;
    const resolved = receipt?.logs.some((l: any) => {
      try { return iface.parseLog(l)?.name === "BetResolved"; } catch { return false; }
    });
    expect(resolved).to.be.true;
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe("Aviator", () => {
  it("should reject multiplier below minimum", async () => {
    const { aviator, player } = await deployFixture();
    await expect(
      aviator.connect(player).placeBet(5000, { value: ethers.parseEther("0.01") })
    ).to.be.revertedWith("Aviator: multiplier too low");
  });

  it("should place bet and resolve via VRF", async () => {
    const { aviator, player } = await deployFixture();
    await expect(
      aviator.connect(player).placeBet(10100, { value: ethers.parseEther("0.01") })
    ).to.emit(aviator, "BetResolved");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe("Roulette", () => {
  it("should reject invalid bet type", async () => {
    const { roulette, player } = await deployFixture();
    await expect(
      roulette.connect(player).placeBet(9, 0, { value: ethers.parseEther("0.01") })
    ).to.be.revertedWith("Roulette: unknown bet type");
  });

  it("should place bet and resolve", async () => {
    const { roulette, player } = await deployFixture();
    await expect(
      roulette.connect(player).placeBet(0, 7, { value: ethers.parseEther("0.01") })
    ).to.emit(roulette, "BetResolved");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe("ProphecyQuests", () => {
  it("should create a campaign with AVAX reward pool", async () => {
    const { quests, creator } = await deployFixture();
    await expect(
      quests.connect(creator).createCampaign(
        "Follow us on X",
        "Follow and retweet",
        0,
        10n,
        86400n,
        { value: ethers.parseEther("0.1") }
      )
    ).to.emit(quests, "CampaignCreated");
  });

  it("should allow player to join and creator to complete quest, minting FAITH", async () => {
    const { quests, faithToken, creator, player } = await deployFixture();
    await quests.connect(creator).createCampaign("Join Discord", "Join and verify", 3n, 5n, 86400n, { value: ethers.parseEther("0.05") });
    await quests.connect(player).joinQuest(0n);
    await quests.connect(creator).completeQuest(0n, player.address);
    expect(await faithToken.balanceOf(player.address)).to.be.gt(0n);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe("LiquidityPool", () => {
  it("should mint LP tokens 1:1 on first deposit", async () => {
    const { liquidityPool, lp1 } = await deployFixture();
    const amt = ethers.parseEther("1");
    await liquidityPool.connect(lp1).deposit({ value: amt });
    expect(await liquidityPool.balanceOf(lp1.address)).to.equal(amt);
  });

  it("should allow stake and unstake after lock period", async () => {
    const { liquidityPool, lp1 } = await deployFixture();
    await liquidityPool.connect(lp1).deposit({ value: ethers.parseEther("1") });
    await liquidityPool.connect(lp1).stake(ethers.parseEther("1"), 0);
    // Fast-forward 31 days
    await ethers.provider.send("evm_increaseTime", [31 * 24 * 60 * 60]);
    await ethers.provider.send("evm_mine", []);
    await expect(liquidityPool.connect(lp1).unstake()).to.not.be.reverted;
  });
});
