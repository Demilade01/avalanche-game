import React, { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useIsMobile } from "../../hooks/use-is-mobile";
import { useAudio } from "../../lib/stores/useAudio";
import { useProgress } from "../../lib/stores/useProgress";
import { useSolBalance } from "../../hooks/useSolBalance";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { requestSolTransferToRecipient } from "../../lib/wallet/sol";
import "../../styles/slot-machine.css";

// Symbol definitions
const SYMBOLS = {
  LOW: ["🍒", "🍋", "🍊", "🍇"], // Low value symbols
  MED: ["🔔", "⭐"], // Medium value symbols
  HIGH: ["💎"], // High value symbol
  WILD: "🌟", // Wild symbol (substitutes)
  SCATTER: "🎰", // Scatter symbol (triggers free spins)
  BONUS: "🎁", // Bonus symbol
};

const ALL_SYMBOLS = [
  ...SYMBOLS.LOW,
  ...SYMBOLS.MED,
  ...SYMBOLS.HIGH,
  SYMBOLS.WILD,
  SYMBOLS.SCATTER,
  SYMBOLS.BONUS,
];

// Paylines configuration (5 reels x 3 rows)
const PAYLINES = [
  [1, 1, 1, 1, 1], // Line 1: Middle row
  [0, 0, 0, 0, 0], // Line 2: Top row
  [2, 2, 2, 2, 2], // Line 3: Bottom row
  [0, 1, 2, 1, 0], // Line 4: V shape
  [2, 1, 0, 1, 2], // Line 5: Inverted V
  [1, 0, 0, 0, 1], // Line 6: Middle high
  [1, 2, 2, 2, 1], // Line 7: Middle low
  [0, 0, 1, 2, 2], // Line 8: Diagonal
  [2, 2, 1, 0, 0], // Line 9: Diagonal reverse
];

// Payout table
const PAYOUTS: Record<string, number[]> = {
  "💎": [0, 0, 50, 200, 1000], // 3, 4, 5 of a kind
  "🔔": [0, 0, 20, 100, 500],
  "⭐": [0, 0, 15, 75, 300],
  "🍇": [0, 0, 10, 50, 200],
  "🍊": [0, 0, 10, 50, 200],
  "🍋": [0, 0, 8, 40, 150],
  "🍒": [0, 0, 5, 25, 100],
  "🌟": [0, 0, 0, 0, 0], // Wild - pays highest matching symbol
};

const REELS = 5;
const ROWS = 3;

type ReelState = {
  isSpinning: boolean;
  intervalId: number | null;
  symbols: string[];
  offset: number;
  speed: number;
  spinTicks: number;
  stopping: boolean;
  targetSymbols: string[];
  landingSet: boolean;
};

type WinLine = {
  lineIndex: number;
  positions: number[][];
  symbols: string[];
  payout: number;
};

const SlotMachine: React.FC = () => {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { stopBackgroundMusic, playHit } = useAudio();
  const { updateLuckProgress } = useProgress();
  const { balance: solBalance } = useSolBalance();
  const { connection } = useConnection();
  const wallet = useWallet();
  console.log(`is wallet connected ?: ${wallet.connected}\n address: ${wallet.publicKey?.toBase58()}`)

  // Audio
  const [spinAudio] = useState(() => new Audio('/sounds/spinning_slot_machine.wav'));
  const [winAudio] = useState(() => new Audio('/sounds/casino_win_sound.wav'));
  const [bigWinAudio] = useState(() => new Audio('/sounds/casino_win_sound.wav'));
  const [loseAudio] = useState(() => new Audio('/sounds/casino_lost_sound.wav'));
  const [scatterAudio] = useState(() => new Audio('/sounds/success.mp3'));

  useEffect(() => {
    spinAudio.loop = true;
    spinAudio.volume = 0.4;
    winAudio.volume = 0.7;
    bigWinAudio.volume = 1.0;
    loseAudio.volume = 0.8;
    scatterAudio.volume = 0.8;
  }, [spinAudio, winAudio, bigWinAudio, loseAudio, scatterAudio]);

  useEffect(() => {
    stopBackgroundMusic();
    return () => {
      spinAudio.pause();
      spinAudio.currentTime = 0;
    };
  }, [stopBackgroundMusic, spinAudio]);

  // Game state
  const [bet, setBet] = useState<number>(0.01);
  const [betLevel, setBetLevel] = useState<number>(1);
  const [coinValue, setCoinValue] = useState<number>(0.01);
  const [activePaylines, setActivePaylines] = useState<number>(9);
  const [unclaimed, setUnclaimed] = useState<number>(0);
  const [totalBet, setTotalBet] = useState<number>(0.01);
  const [reels, setReels] = useState<ReelState[]>(() =>
    Array.from({ length: REELS }, () => ({
      isSpinning: false,
      intervalId: null,
      symbols: Array.from({ length: ROWS }, () => ALL_SYMBOLS[Math.floor(Math.random() * ALL_SYMBOLS.length)]),
      offset: 0,
      speed: 15,
      spinTicks: 0,
      stopping: false,
      targetSymbols: [],
      landingSet: false,
    }))
  );
  const [isSpinning, setIsSpinning] = useState(false);
  const [autoSpin, setAutoSpin] = useState(false);
  const [autoSpinCount, setAutoSpinCount] = useState(10);
  const [autoSpinRemaining, setAutoSpinRemaining] = useState(0);
  const [quickSpin, setQuickSpin] = useState(false);
  const [winLines, setWinLines] = useState<WinLine[]>([]);
  const [lastWin, setLastWin] = useState<number>(0);
  const [showWinAnimation, setShowWinAnimation] = useState(false);
  const [showLossAnimation, setShowLossAnimation] = useState(false);
  const [freeSpinsRemaining, setFreeSpinsRemaining] = useState(0);
  const [multiplier, setMultiplier] = useState(1);
  const [showPaytable, setShowPaytable] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [gameStats, setGameStats] = useState({
    totalSpins: 0,
    totalWins: 0,
    totalWagered: 0,
    totalWon: 0,
    biggestWin: 0,
  });

  const reelRefs = useRef<(HTMLDivElement | null)[]>(Array(REELS).fill(null));
  const itemHeights = useRef<number[]>(Array(REELS).fill(0));

  // Calculate total bet
  useEffect(() => {
    setTotalBet(bet * betLevel * activePaylines);
  }, [bet, betLevel, activePaylines]);

  // Measure reel heights
  const measureHeights = useCallback(() => {
    reelRefs.current.forEach((ref, index) => {
      if (ref) {
        const symbolEl = ref.querySelector('.slot-symbol');
        if (symbolEl) {
          itemHeights.current[index] = symbolEl.getBoundingClientRect().height;
        }
      }
    });
  }, []);

  useEffect(() => {
    measureHeights();
    const timeout = setTimeout(measureHeights, 500);
    window.addEventListener("resize", measureHeights);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("resize", measureHeights);
    };
  }, [measureHeights]);

  // Generate random symbol
  const randomSymbol = (): string => {
    const rand = Math.random();
    if (rand < 0.02) return SYMBOLS.BONUS; // 2% bonus
    if (rand < 0.05) return SYMBOLS.SCATTER; // 3% scatter
    if (rand < 0.08) return SYMBOLS.WILD; // 3% wild
    if (rand < 0.20) return SYMBOLS.HIGH[0]; // 12% high
    if (rand < 0.40) return SYMBOLS.MED[Math.floor(Math.random() * SYMBOLS.MED.length)]; // 20% medium
    return SYMBOLS.LOW[Math.floor(Math.random() * SYMBOLS.LOW.length)]; // 60% low
  };

  // Start spinning a reel
  const startReelSpin = (reelIndex: number) => {
      setReels(prev => {
        const updated = [...prev];
      const reel = { ...updated[reelIndex] };
      
      if (reel.intervalId) {
        clearInterval(reel.intervalId);
      }

      reel.isSpinning = true;
      reel.stopping = false;
      reel.landingSet = false;
      reel.offset = 0;
      reel.speed = quickSpin ? 25 : 15;
      reel.spinTicks = 0;

      const intervalId = window.setInterval(() => {
        setReels(current => {
          const currentReel = { ...current[reelIndex] };
          const itemH = itemHeights.current[reelIndex] || 100;

          if (!currentReel.stopping && currentReel.spinTicks < 40) {
            currentReel.speed = Math.min(quickSpin ? 30 : 20, currentReel.speed * 1.05);
            currentReel.spinTicks += 1;
          }

          currentReel.offset += currentReel.speed;

          if (currentReel.stopping && currentReel.speed > 2) {
            currentReel.speed *= 0.95;
          }

          if (currentReel.offset >= itemH) {
            currentReel.offset -= itemH;
            
            if (currentReel.stopping && !currentReel.landingSet) {
              currentReel.symbols = [...currentReel.targetSymbols];
              currentReel.landingSet = true;
            } else {
              // Add random symbol during spin
              const newSymbol = randomSymbol();
              currentReel.symbols = [newSymbol, ...currentReel.symbols.slice(0, ROWS - 1)];
            }

            if (currentReel.stopping && currentReel.speed <= 2 && currentReel.landingSet) {
              currentReel.isSpinning = false;
              currentReel.stopping = false;
              currentReel.speed = 15;
              currentReel.spinTicks = 0;
              currentReel.offset = 0;
              if (currentReel.intervalId) {
                clearInterval(currentReel.intervalId);
              }
              currentReel.intervalId = null;
            }
          }

          const updated = [...current];
          updated[reelIndex] = currentReel;
        return updated;
      });
    }, 16);

      reel.intervalId = intervalId;
      updated[reelIndex] = reel;
      return updated;
    });
  };

  // Stop a reel
  const stopReel = (reelIndex: number, targetSymbols: string[]) => {
    setReels(prev => {
      const updated = [...prev];
      updated[reelIndex] = {
        ...updated[reelIndex],
        stopping: true,
        targetSymbols,
      };
      return updated;
    });
  };

  // Check for wins
  const checkWins = useCallback((reelSymbols: string[][]): WinLine[] => {
    const wins: WinLine[] = [];
    const grid = reelSymbols;

    // Check each payline
    PAYLINES.slice(0, activePaylines).forEach((payline, lineIndex) => {
      const lineSymbols = payline.map((row, reel) => grid[reel][row]);
      const positions = payline.map((row, reel) => [reel, row]);

      // Check for wild substitutions
      let checkedSymbols = [...lineSymbols];
      let baseSymbol: string | null = null;

      // Find first non-wild symbol
      for (const sym of checkedSymbols) {
        if (sym !== SYMBOLS.WILD && sym !== SYMBOLS.SCATTER && sym !== SYMBOLS.BONUS) {
          baseSymbol = sym;
          break;
        }
      }

      // Replace wilds with base symbol
      if (baseSymbol) {
        checkedSymbols = checkedSymbols.map(sym => 
          sym === SYMBOLS.WILD ? baseSymbol! : sym
        );
      }

      // Count matches
      if (baseSymbol) {
        const matchCount = checkedSymbols.filter(s => s === baseSymbol).length + 
                         checkedSymbols.filter(s => s === SYMBOLS.WILD).length;
        
        if (matchCount >= 3) {
          const payoutTable = PAYOUTS[baseSymbol] || PAYOUTS["🍒"];
          const payout = payoutTable[matchCount - 1] || 0;
          
          if (payout > 0) {
            wins.push({
              lineIndex,
              positions,
              symbols: lineSymbols,
              payout: payout * betLevel * multiplier,
            });
          }
        }
      }
    });

    // Check for scatter wins (anywhere on screen)
    const scatterCount = grid.flat().filter(s => s === SYMBOLS.SCATTER).length;
    if (scatterCount >= 3) {
      const scatterPayouts = [0, 0, 5, 20, 100];
      const scatterPayout = scatterPayouts[scatterCount - 1] || 0;
      if (scatterPayout > 0) {
        wins.push({
          lineIndex: -1,
          positions: [],
          symbols: [],
          payout: scatterPayout * betLevel * multiplier,
        });

        // Trigger free spins
        const freeSpins = scatterCount === 3 ? 10 : scatterCount === 4 ? 15 : 20;
        setFreeSpinsRemaining(prev => prev + freeSpins);
      }
    }

    return wins;
  }, [activePaylines, betLevel, multiplier]);

  // Main spin function
  const handleSpin = useCallback(async () => {
    console.log("inside handle spin");
    if (isSpinning) return;
    
    const currentBalance = solBalance ?? 0;
    const isFreeSpin = freeSpinsRemaining > 0;

    console.log(`is free spin ?: ${isFreeSpin}`)
    
    if (!isFreeSpin && (totalBet <= 0 || totalBet > currentBalance)) {
      return;
    }

    setIsSpinning(true);
    setWinLines([]);
    setLastWin(0);
    setShowWinAnimation(false);
    setShowLossAnimation(false);

    // Deduct bet only if not free spin
    if (!isFreeSpin) {
      console.log("starting to init transfer")
      try {
        const house = new PublicKey("ATMeXPi4txKPXgCZHy2r3mUM7aVXgm6LR8MSN2U3mGEy");
        if (wallet.publicKey && wallet.signTransaction) {
            await requestSolTransferToRecipient({ 
              connection, 
              wallet: wallet as any, 
              recipient: house, 
              solAmount: totalBet, 
              actuallySend: true 
            });

            console.log("transfer complete")
        }
      } catch (e) {
          console.log("an error occured during transfer: ",e);
          setIsSpinning(false);
        return;
      }

      // Scroll to top to show the slot animation
      document.querySelector('.modern-slot-machine')?.scrollTo({ top: 0, behavior: 'smooth' });

      // Update stats
      setGameStats(prev => ({
        ...prev,
        totalSpins: prev.totalSpins + 1,
        totalWagered: prev.totalWagered + totalBet,
      }));
    } else {
      // Update stats for free spins
      setGameStats(prev => ({
        ...prev,
        totalSpins: prev.totalSpins + 1,
      }));
    }

    playHit();

    // Play spin sound
    try {
      spinAudio.currentTime = 0;
      await spinAudio.play();
    } catch {}

    // Generate final symbols
    const finalSymbols: string[][] = [];
    for (let reel = 0; reel < REELS; reel++) {
      const reelSymbols: string[] = [];
      for (let row = 0; row < ROWS; row++) {
        reelSymbols.push(randomSymbol());
      }
      finalSymbols.push(reelSymbols);
    }

    // Start spinning all reels
    for (let i = 0; i < REELS; i++) {
      setTimeout(() => startReelSpin(i), i * 150);
    }

    // Stop reels sequentially
    const stopDelays = quickSpin ? [800, 1000, 1200, 1400, 1600] : [1500, 1800, 2100, 2400, 2700];
    stopDelays.forEach((delay, i) => {
      setTimeout(() => stopReel(i, finalSymbols[i]), delay);
    });

    // Check for wins after all reels stop
    setTimeout(() => {
      const checkInterval = setInterval(() => {
        setReels(current => {
          const allStopped = current.every(r => !r.isSpinning);
          if (allStopped) {
            clearInterval(checkInterval);
            spinAudio.pause();
            spinAudio.currentTime = 0;

            // Check wins
            const currentGrid = current.map(r => r.symbols);
            const wins = checkWins(currentGrid);
            
            if (wins.length > 0) {
              const totalWin = wins.reduce((sum, w) => sum + w.payout, 0);
              setWinLines(wins);
              setLastWin(totalWin);
              setUnclaimed(prev => prev + totalWin);
              
              setGameStats(prev => ({
                ...prev,
                totalWins: prev.totalWins + 1,
                totalWon: prev.totalWon + totalWin,
                biggestWin: Math.max(prev.biggestWin, totalWin),
              }));

              // Play win sound
              try {
                if (totalWin >= totalBet * 50) {
                  bigWinAudio.currentTime = 0;
                  bigWinAudio.play();
                } else {
                  winAudio.currentTime = 0;
                  winAudio.play();
                }
                } catch {}

              // Show win animation
              setShowWinAnimation(true);
              setTimeout(() => setShowWinAnimation(false), 3000);

              // Update luck
              updateLuckProgress(Math.min(2, totalWin / totalBet * 0.1));
            } else {
              // No win - show loss animation
              setLastWin(0);
              setShowLossAnimation(true);
              setTimeout(() => setShowLossAnimation(false), 3000);
              
              // Play lose sound
              try {
                loseAudio.currentTime = 0;
                loseAudio.play();
              } catch {}
              
              updateLuckProgress(-0.5);
            }

            setIsSpinning(false);

            // Continue auto-spin if enabled
            if (autoSpin && autoSpinRemaining > 0) {
              setAutoSpinRemaining(prev => prev - 1);
              if (autoSpinRemaining > 1) {
                setTimeout(() => handleSpin(), 2000);
              } else {
                setAutoSpin(false);
                setAutoSpinRemaining(0);
              }
            } else if (freeSpinsRemaining > 0) {
              setFreeSpinsRemaining(prev => prev - 1);
              setTimeout(() => handleSpin(), 2000);
            }
          }
          return current;
        });
      }, 50);
    }, Math.max(...stopDelays) + 500);
  }, [isSpinning, totalBet, solBalance, wallet, connection, quickSpin, playHit, spinAudio, winAudio, bigWinAudio, checkWins, updateLuckProgress, autoSpin, autoSpinRemaining, freeSpinsRemaining]);

  // Auto-spin handler
  const handleAutoSpin = () => {
    if (autoSpin) {
      setAutoSpin(false);
      setAutoSpinRemaining(0);
    } else if (autoSpinCount > 0) {
      setAutoSpin(true);
      setAutoSpinRemaining(autoSpinCount);
      handleSpin();
    }
  };

  // Bet management
  const adjustBet = (amount: number) => {
    const newBet = Math.max(0.01, Math.min((solBalance ?? 0), bet + amount));
    setBet(Number(newBet.toFixed(4)));
  };

  const setBetPercent = (percent: number) => {
    const newBet = ((solBalance ?? 0) * percent / 100);
    setBet(Number(Math.max(0.01, newBet).toFixed(4)));
  };

  const maxBet = () => {
    setBet(Number(Math.max(0.01, (solBalance ?? 0) * 0.1).toFixed(4)));
    setBetLevel(10);
    setActivePaylines(9);
  };

  const currentBalance = solBalance ?? 0;
  const canSpin = !isSpinning && (
    freeSpinsRemaining > 0 || 
    (totalBet > 0 && totalBet <= currentBalance)
  );

  return (
    <div className={`modern-slot-machine ${isMobile ? 'mobile' : 'desktop'}`}>
      {/* Background */}
      <div className="slot-bg">
        <img src="/scenes/casino_scene.png" alt="Casino" />
        <div className="slot-overlay" />
      </div>

      {/* Header */}
      <div className="slot-header">
        <button className="back-btn" onClick={() => navigate('/casino')}>
          ←
        </button>
        
        <div className="header-center">
          <span className="game-title">🎰 SLOTS</span>
        </div>

        <div className="header-info">
          <div className="balance-display">
            <span className="label">Balance:</span>
            <span className="value">{currentBalance.toFixed(4)} SOL</span>
          </div>
          <div className="balance-display">
            <span className="label">Unclaimed:</span>
            <span className="value gold">{unclaimed.toFixed(4)} SOL</span>
          </div>
          {freeSpinsRemaining > 0 && (
            <div className="balance-display free-spins">
              <span className="label">Free Spins:</span>
              <span className="value">{freeSpinsRemaining}</span>
            </div>
          )}
        </div>
        <div className="header-controls">
          <button 
            className={`icon-btn ${showPaytable ? 'active' : ''}`}
            onClick={() => setShowPaytable(!showPaytable)}
            title="Paytable"
          >
            📊
          </button>
          <button 
            className={`icon-btn ${showStats ? 'active' : ''}`}
            onClick={() => setShowStats(!showStats)}
            title="Statistics"
          >
            📈
          </button>
          <button 
            className={`icon-btn ${quickSpin ? 'active' : ''}`}
            onClick={() => setQuickSpin(!quickSpin)}
            title="Quick Spin"
          >
            ⚡
          </button>
          <button 
            className={`icon-btn ${showRules ? 'active' : ''}`}
            onClick={() => setShowRules(!showRules)}
            title="Rules"
          >
            📜
          </button>
        </div>
      </div>

      {/* Main Game Area */}
      <div className="slot-game-area">
        {/* Slot Machine */}
        <div className="slot-machine-container">
          <div className="slot-machine-frame">
            {/* Reels */}
            <div className="reels-container">
              {reels.map((reel, reelIndex) => (
                <div 
                  key={reelIndex} 
                  className="reel-column"
                  ref={el => reelRefs.current[reelIndex] = el}
                >
                  <div className="reel-mask">
                    {reel.isSpinning ? (
                      <div 
                        className="reel-scroll"
                        style={{ 
                          transform: `translateY(${reel.offset}px)`,
                          transition: reel.stopping ? 'none' : 'transform 0.1s linear'
                        }}
                      >
                        {[...Array(20)].map((_, i) => (
                          <div key={i} className="slot-symbol">
                            {i < ROWS ? reel.symbols[i] : randomSymbol()}
                          </div>
                  ))}
                </div>
              ) : (
                      reel.symbols.map((symbol, rowIndex) => (
                        <div 
                          key={rowIndex} 
                          className={`slot-symbol ${winLines.some(w => 
                            w.positions.some(([r, c]) => r === reelIndex && c === rowIndex)
                          ) ? 'winning' : ''}`}
                        >
                          {symbol}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Win Lines Overlay */}
            {winLines.length > 0 && winLines.map((win, i) => (
              <svg key={i} className="win-line" viewBox="0 0 500 300">
                <path
                  d={`M ${(win.positions[0][0] + 0.5) * 100} ${(win.positions[0][1] + 0.5) * 100} ${win.positions.slice(1).map(([r, c]) => `L ${(r + 0.5) * 100} ${(c + 0.5) * 100}`).join(' ')}`}
                  stroke="#ffd166"
                  strokeWidth="4"
                  fill="none"
                  className="win-line-path"
                />
              </svg>
            ))}

            {/* Particle Effects */}
            {showWinAnimation && (
              <div className="particles">
                {[...Array(50)].map((_, i) => (
                  <div key={i} className="particle" style={{
                    left: `${Math.random() * 100}%`,
                    animationDelay: `${Math.random() * 0.5}s`,
                    animationDuration: `${1 + Math.random()}s`
                  }}>🎉</div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Control Panel */}
        <div className="control-panel">
          {/* Bet Controls */}
          <div className="bet-controls">
            <div className="bet-row">
              <label>Bet Amount:</label>
              <div className="bet-input-group">
                <button className="bet-btn-small" onClick={() => adjustBet(-0.01)} disabled={isSpinning}>-</button>
                <input
                  type="number"
                  className="bet-input"
                  value={bet}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value) || 0.01;
                    setBet(Math.max(0.01, Math.min(currentBalance, val)));
                  }}
                  disabled={isSpinning}
                  step="0.01"
                  min="0.01"
                  max={currentBalance}
                />
                <button className="bet-btn-small" onClick={() => adjustBet(0.01)} disabled={isSpinning}>+</button>
              </div>
            </div>

            <div className="bet-row">
              <label>Bet Level:</label>
              <div className="bet-level-controls">
                {[1, 2, 5, 10].map(level => (
                  <button
                    key={level}
                    className={`bet-level-btn ${betLevel === level ? 'active' : ''}`}
                    onClick={() => setBetLevel(level)}
                    disabled={isSpinning}
                  >
                    {level}x
                  </button>
                ))}
              </div>
            </div>

            <div className="bet-row">
              <label>Paylines:</label>
              <div className="paylines-control">
                <button 
                  className="payline-btn"
                  onClick={() => setActivePaylines(p => Math.max(1, p - 1))}
                  disabled={isSpinning}
                >
                  −
                </button>
                <span className="payline-count">{activePaylines}</span>
                <button 
                  className="payline-btn"
                  onClick={() => setActivePaylines(p => Math.min(9, p + 1))}
                  disabled={isSpinning}
                >
                  +
                </button>
              </div>
            </div>

            <div className="bet-row">
              <label>Total Bet:</label>
              <div className="total-bet-display">
                {totalBet.toFixed(4)} SOL
              </div>
            </div>
          </div>

          {/* Quick Bet Buttons */}
          <div className="quick-bet-buttons">
            <button className="quick-bet" onClick={() => setBetPercent(5)} disabled={isSpinning}>5%</button>
            <button className="quick-bet" onClick={() => setBetPercent(10)} disabled={isSpinning}>10%</button>
            <button className="quick-bet" onClick={() => setBetPercent(25)} disabled={isSpinning}>25%</button>
            <button className="quick-bet" onClick={() => setBetPercent(50)} disabled={isSpinning}>50%</button>
            <button className="quick-bet" onClick={() => maxBet()} disabled={isSpinning}>MAX</button>
          </div>

          {/* Main Action Buttons */}
          <div className="action-buttons">
            <button
              className={`spin-btn ${!canSpin ? 'disabled' : ''} ${isSpinning ? 'spinning' : ''}`}
              onClick={handleSpin}
              disabled={!canSpin}
            >
              {isSpinning ? 'SPINNING...' : freeSpinsRemaining > 0 ? `FREE SPIN (${freeSpinsRemaining})` : 'SPIN'}
            </button>
            
            <div className="secondary-actions">
              <div className="auto-spin-group">
                <button
                  className={`auto-spin-btn ${autoSpin ? 'active' : ''}`}
                  onClick={handleAutoSpin}
                  disabled={(isSpinning && !autoSpin) || autoSpinCount <= 0}
                >
                  AUTO
                </button>
                <input
                  type="number"
                  className="auto-spin-input"
                  value={autoSpinCount}
                  onChange={(e) => {
                    const val = parseInt(e.target.value) || 0;
                    setAutoSpinCount(Math.max(0, Math.min(100, val)));
                  }}
                  disabled={isSpinning}
                  min="1"
                  max="100"
                />
              </div>
              <button
                className="cashout-btn"
                onClick={() => {
                  if (unclaimed > 0) {
                    setUnclaimed(0);
                    playHit();
                  }
                }}
                disabled={unclaimed === 0 || isSpinning}
              >
                CASHOUT
              </button>
            </div>

            {(autoSpin || freeSpinsRemaining > 0) && (
              <div className="auto-spin-info">
                {autoSpin && `Auto: ${autoSpinRemaining} spins left`}
                {freeSpinsRemaining > 0 && `Free Spins: ${freeSpinsRemaining}`}
              </div>
            )}
          </div>

          {/* Win Display */}
          {lastWin > 0 && (
            <div className="win-display">
              <div className="win-amount">WIN: {lastWin.toFixed(4)} SOL</div>
              {winLines.length > 0 && (
                <div className="win-details">
                  {winLines.map((w, i) => (
                    <div key={i} className="win-line-info">
                      Line {w.lineIndex + 1}: {w.payout.toFixed(4)} SOL
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Paytable Modal */}
      {showPaytable && (
        <div className="modal-overlay" onClick={() => setShowPaytable(false)}>
          <div className="modal-content paytable-modal" onClick={e => e.stopPropagation()}>
            <h2>📊 PAYTABLE</h2>
            <div className="paytable-content">
              <div className="paytable-section">
                <h3>Symbol Payouts</h3>
                <table className="paytable-table">
                  <thead>
                    <tr>
                      <th>Symbol</th>
                      <th>3</th>
                      <th>4</th>
                      <th>5</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(PAYOUTS).filter(([s]) => s !== "🌟").map(([symbol, payout]) => (
                      <tr key={symbol}>
                        <td className="symbol-cell">{symbol}</td>
                        {payout.slice(2).map((p, i) => (
                          <td key={i}>{p}x</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="paytable-section">
                <h3>Special Symbols</h3>
                <div className="special-symbols">
                  <div><span className="symbol-cell">{SYMBOLS.WILD}</span> - Wild (substitutes)</div>
                  <div><span className="symbol-cell">{SYMBOLS.SCATTER}</span> - Scatter (triggers free spins)</div>
                  <div><span className="symbol-cell">{SYMBOLS.BONUS}</span> - Bonus symbol</div>
                </div>
              </div>
            </div>
            <button className="modal-close" onClick={() => setShowPaytable(false)}>CLOSE</button>
          </div>
        </div>
      )}

      {/* Statistics Modal */}
      {showStats && (
        <div className="modal-overlay" onClick={() => setShowStats(false)}>
          <div className="modal-content stats-modal" onClick={e => e.stopPropagation()}>
            <h2>📈 STATISTICS</h2>
            <div className="stats-content">
              <div className="stat-item">
                <span className="stat-label">Total Spins:</span>
                <span className="stat-value">{gameStats.totalSpins}</span>
              </div>
              <div className="stat-item">
                <span className="stat-label">Total Wagered:</span>
                <span className="stat-value">{gameStats.totalWagered.toFixed(4)} SOL</span>
              </div>
              <div className="stat-item">
                <span className="stat-label">Total Won:</span>
                <span className="stat-value">{gameStats.totalWon.toFixed(4)} SOL</span>
              </div>
              <div className="stat-item">
                <span className="stat-label">Wins:</span>
                <span className="stat-value">{gameStats.totalWins}</span>
              </div>
              <div className="stat-item">
                <span className="stat-label">Win Rate:</span>
                <span className="stat-value">
                  {gameStats.totalSpins > 0 
                    ? ((gameStats.totalWins / gameStats.totalSpins) * 100).toFixed(1)
                    : 0}%
                </span>
              </div>
              <div className="stat-item">
                <span className="stat-label">Biggest Win:</span>
                <span className="stat-value gold">{gameStats.biggestWin.toFixed(4)} SOL</span>
              </div>
            </div>
            <button className="modal-close" onClick={() => setShowStats(false)}>CLOSE</button>
          </div>
        </div>
      )}

      {/* Rules Modal */}
      {showRules && (
        <div className="modal-overlay" onClick={() => setShowRules(false)}>
          <div className="modal-content rules-modal" onClick={e => e.stopPropagation()}>
            <h2>📜 GAME RULES</h2>
            <div className="rules-content">
              <ul>
                <li>Set your bet amount and bet level using the controls</li>
                <li>Choose the number of active paylines (1-9)</li>
                <li>Press SPIN to start the reels</li>
                <li>Win by matching 3+ symbols on active paylines</li>
                <li>Wild symbols substitute for any symbol</li>
                <li>3+ Scatter symbols trigger free spins</li>
                <li>Use AUTO SPIN for continuous gameplay</li>
                <li>Enable QUICK SPIN for faster animations</li>
                <li>Winnings accumulate in Unclaimed - press CASHOUT to claim</li>
              </ul>
            </div>
            <button className="modal-close" onClick={() => setShowRules(false)}>CLOSE</button>
          </div>
        </div>
      )}

      {/* Big Win Celebration */}
      {showWinAnimation && lastWin >= totalBet * 50 && (
        <div className="big-win-celebration">
          <div className="big-win-text">BIG WIN!</div>
          <div className="big-win-amount">{lastWin.toFixed(4)} SOL</div>
        </div>
      )}

      {/* Try Again Loss Animation */}
      {showLossAnimation && (
        <div className="try-again-celebration">
          <div className="try-again-text">TRY AGAIN!</div>
          <div className="try-again-subtext">Better luck next spin!</div>
        </div>
      )}
    </div>
  );
};

export default SlotMachine;
