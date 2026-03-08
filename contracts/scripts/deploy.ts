import { ethers } from "hardhat";
import * as dotenv from "dotenv";
dotenv.config();

// Chainlink VRF V2.5 Fuji Testnet config
const VRF_COORDINATOR_FUJI = "0x2eD832Ba664535e5886b75D64C46EB9a228C2610";
const KEY_HASH_FUJI = "0x354d2f95da55398f44b7cff77da56283d9c6c829a4bdf1bbcaf2ad6a4d081f61";

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deploying with account:", deployer.address);
  console.log("Balance:", ethers.formatEther(await ethers.provider.getBalance(deployer.address)), "AVAX");

  const subscriptionId = process.env.VRF_SUBSCRIPTION_ID
    ? BigInt(process.env.VRF_SUBSCRIPTION_ID)
    : BigInt(0);

  if (subscriptionId === BigInt(0)) {
    console.warn("⚠️  VRF_SUBSCRIPTION_ID not set in .env — set it before deploying to testnet!");
  }

  // ── 1. CasinoVault ─────────────────────────────────────────────────────────
  console.log("\n[1/7] Deploying CasinoVault...");
  const CasinoVault = await ethers.getContractFactory("CasinoVault");
  const casinoVault = await CasinoVault.deploy();
  await casinoVault.waitForDeployment();
  const vaultAddr = await casinoVault.getAddress();
  console.log("✅ CasinoVault:", vaultAddr);

  // Seed vault with initial liquidity (0.1 AVAX)
  const seedTx = await casinoVault.depositLiquidity({ value: ethers.parseEther("0.1") });
  await seedTx.wait();
  console.log("   💰 Seeded vault with 0.1 AVAX");

  // ── 2. LiquidityPool ───────────────────────────────────────────────────────
  console.log("\n[2/7] Deploying LiquidityPool...");
  const LiquidityPool = await ethers.getContractFactory("LiquidityPool");
  const liquidityPool = await LiquidityPool.deploy();
  await liquidityPool.waitForDeployment();
  const lpAddr = await liquidityPool.getAddress();
  console.log("✅ LiquidityPool:", lpAddr);

  // ── 3. FaithToken ──────────────────────────────────────────────────────────
  console.log("\n[3/7] Deploying FaithToken...");
  const FaithToken = await ethers.getContractFactory("FaithToken");
  const faithToken = await FaithToken.deploy();
  await faithToken.waitForDeployment();
  const faithAddr = await faithToken.getAddress();
  console.log("✅ FaithToken:", faithAddr);

  // ── 4. CoinFlip ────────────────────────────────────────────────────────────
  console.log("\n[4/7] Deploying CoinFlip...");
  const CoinFlip = await ethers.getContractFactory("CoinFlip");
  const coinFlip = await CoinFlip.deploy(
    VRF_COORDINATOR_FUJI,
    KEY_HASH_FUJI,
    subscriptionId,
    vaultAddr
  );
  await coinFlip.waitForDeployment();
  const coinFlipAddr = await coinFlip.getAddress();
  console.log("✅ CoinFlip:", coinFlipAddr);

  // ── 5. Aviator ─────────────────────────────────────────────────────────────
  console.log("\n[5/7] Deploying Aviator...");
  const Aviator = await ethers.getContractFactory("Aviator");
  const aviator = await Aviator.deploy(
    VRF_COORDINATOR_FUJI,
    KEY_HASH_FUJI,
    subscriptionId,
    vaultAddr
  );
  await aviator.waitForDeployment();
  const aviatorAddr = await aviator.getAddress();
  console.log("✅ Aviator:", aviatorAddr);

  // ── 6. Roulette ────────────────────────────────────────────────────────────
  console.log("\n[6/7] Deploying Roulette...");
  const Roulette = await ethers.getContractFactory("Roulette");
  const roulette = await Roulette.deploy(
    VRF_COORDINATOR_FUJI,
    KEY_HASH_FUJI,
    subscriptionId,
    vaultAddr
  );
  await roulette.waitForDeployment();
  const rouletteAddr = await roulette.getAddress();
  console.log("✅ Roulette:", rouletteAddr);

  // ── 7. ProphecyQuests ──────────────────────────────────────────────────────
  console.log("\n[7/7] Deploying ProphecyQuests...");
  const ProphecyQuests = await ethers.getContractFactory("ProphecyQuests");
  const prophecyQuests = await ProphecyQuests.deploy(faithAddr);
  await prophecyQuests.waitForDeployment();
  const questsAddr = await prophecyQuests.getAddress();
  console.log("✅ ProphecyQuests:", questsAddr);

  // ── Authorize game contracts on the vault ───────────────────────────────────
  console.log("\n🔗 Authorizing game contracts on CasinoVault...");
  await (await casinoVault.authorizeGame(coinFlipAddr)).wait();
  await (await casinoVault.authorizeGame(aviatorAddr)).wait();
  await (await casinoVault.authorizeGame(rouletteAddr)).wait();
  console.log("   ✅ CoinFlip, Aviator, Roulette authorized");

  // ── Authorize ProphecyQuests to mint FaithToken ────────────────────────────
  await (await faithToken.addMinter(questsAddr)).wait();
  console.log("   ✅ ProphecyQuests authorized to mint FAITH");

  // ── Summary ────────────────────────────────────────────────────────────────
  console.log("\n═══════════════════════════════════════════════════════");
  console.log("🎰✝️  THE CASINO AND THE CHURCH — DEPLOYMENT COMPLETE");
  console.log("═══════════════════════════════════════════════════════");
  console.log(`CASINO_VAULT_ADDRESS=${vaultAddr}`);
  console.log(`LIQUIDITY_POOL_ADDRESS=${lpAddr}`);
  console.log(`FAITH_TOKEN_ADDRESS=${faithAddr}`);
  console.log(`COINFLIP_ADDRESS=${coinFlipAddr}`);
  console.log(`AVIATOR_ADDRESS=${aviatorAddr}`);
  console.log(`ROULETTE_ADDRESS=${rouletteAddr}`);
  console.log(`PROPHECY_QUESTS_ADDRESS=${questsAddr}`);
  console.log("═══════════════════════════════════════════════════════");
  console.log("\n📋 Next steps:");
  console.log("  1. Copy the addresses above into contracts/.env");
  console.log("  2. Add deployed contracts as VRF subscription consumers");
  console.log("     → https://vrf.chain.link/fuji");
  console.log("  3. Update client/.env.local with the addresses");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
