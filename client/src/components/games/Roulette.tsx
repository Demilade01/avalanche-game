import React, { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useIsMobile } from "../../hooks/use-is-mobile";
import { useAudio } from "../../lib/stores/useAudio";
import { useProgress } from "../../lib/stores/useProgress";
import { useSolBalance } from "../../hooks/useSolBalance";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { requestSolTransferToRecipient } from "../../lib/wallet/sol";
import "../../styles/roulette.css";

// European Roulette Numbers (0-36)
const ROULETTE_NUMBERS = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26
];

// Red numbers
const RED_NUMBERS = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];

// Bet types and payouts
const BET_PAYOUTS = {
  straight: 35,    // Single number
  split: 17,       // Two adjacent numbers
  street: 11,      // Three numbers in a row
  corner: 8,       // Four numbers forming a square
  line: 5,         // Six numbers in two adjacent rows
  column: 2,        // 12 numbers in a column
  dozen: 2,         // 12 numbers (1-12, 13-24, 25-36)
  red: 1,          // Red numbers
  black: 1,        // Black numbers
  even: 1,         // Even numbers
  odd: 1,          // Odd numbers
  low: 1,          // 1-18
  high: 1,         // 19-36
};

type Bet = {
  id: string;
  type: keyof typeof BET_PAYOUTS;
  numbers: number[];
  amount: number;
  position?: { x: number; y: number };
};

type RouletteProps = {};

const Roulette: React.FC<RouletteProps> = () => {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { stopBackgroundMusic, playHit } = useAudio();
  const { updateLuckProgress } = useProgress();
  const { balance: solBalance } = useSolBalance();
  const { connection } = useConnection();
  const wallet = useWallet();
  console.log(`is wallet connected ?: ${wallet.connected}\n address: ${wallet.publicKey?.toBase58()}`)
  

  // Audio
  const [spinAudio] = useState(() => new Audio('/sounds/roulette-wheel-sound.mp3'));
  const [winAudio] = useState(() => new Audio('/sounds/casino_win_sound.wav'));
  const [loseAudio] = useState(() => new Audio('/sounds/casino_lost_sound.wav'));
  const [chipAudio] = useState(() => new Audio('/sounds/hit.mp3'));

  useEffect(() => {
    spinAudio.loop = false;
    spinAudio.volume = 0.6;
    winAudio.volume = 0.7;
    loseAudio.volume = 0.8;
    chipAudio.volume = 0.5;
  }, [spinAudio, winAudio, loseAudio, chipAudio]);

  useEffect(() => {
    stopBackgroundMusic();
    return () => {
      spinAudio.pause();
      spinAudio.currentTime = 0;
    };
  }, [stopBackgroundMusic, spinAudio]);

  // Game state
  const [betAmount, setBetAmount] = useState<number>(0.01);
  const [betInput, setBetInput] = useState<string>('0.01');
  const [bets, setBets] = useState<Bet[]>([]);
  const [isSpinning, setIsSpinning] = useState(false);
  const [winningNumber, setWinningNumber] = useState<number | null>(null);
  const [wheelRotation, setWheelRotation] = useState<number>(0);
  const [lastWin, setLastWin] = useState<number>(0);
  const [unclaimed, setUnclaimed] = useState<number>(0);
  const [showWinAnimation, setShowWinAnimation] = useState(false);
  const [showLossAnimation, setShowLossAnimation] = useState(false);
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

  const wheelRef = useRef<HTMLDivElement>(null);
  const animationFrameRef = useRef<number | null>(null);

  // Calculate total bet
  const totalBet = bets.reduce((sum, bet) => sum + bet.amount, 0);

  // Require a connected wallet to play; effective balance is zero otherwise.
  const effectiveBalance = wallet.connected && wallet.publicKey ? (solBalance ?? 0) : 0;
  const currentBalance = solBalance ?? 0;
  const canSpin = !isSpinning && bets.length > 0 && totalBet <= effectiveBalance;

  // Redirect to homepage if wallet is not connected.
  // useEffect(() => {
  //   if (!wallet.connected || !wallet.publicKey) {
  //     navigate('/');
  //   }
  // }, [wallet.connected, wallet.publicKey, navigate]);

  // Place a bet
  const placeBet = useCallback((type: keyof typeof BET_PAYOUTS, numbers: number[], position?: { x: number; y: number }) => {
    if (isSpinning || betAmount <= 0) return;
    if (!wallet.connected || !wallet.publicKey) {
      navigate('/');
      return;
    }

    if (totalBet + betAmount > effectiveBalance) {
      return;
    }

    playHit();
    chipAudio.currentTime = 0;
    chipAudio.play().catch(() => {});

    const newBet: Bet = {
      id: `${Date.now()}-${Math.random()}`,
      type,
      numbers,
      amount: betAmount,
      position,
    };

    setBets(prev => [...prev, newBet]);
  }, [betAmount, isSpinning, effectiveBalance, totalBet, playHit, chipAudio, wallet.connected, wallet.publicKey, navigate]);

  // Clear all bets
  const clearBets = useCallback(() => {
    if (isSpinning) return;
    playHit();
    setBets([]);
  }, [isSpinning, playHit]);

  // Remove a specific bet
  const removeBet = useCallback((betId: string) => {
    if (isSpinning) return;
    playHit();
    setBets(prev => prev.filter(bet => bet.id !== betId));
  }, [isSpinning, playHit]);

  // Adjust bet amount
  const adjustBet = (amount: number) => {
    const newBet = Math.max(0.01, Math.min(effectiveBalance, betAmount + amount));
    const rounded = Number(newBet.toFixed(4));
    setBetAmount(rounded);
    setBetInput(rounded.toFixed(4));
  };

  const setBetPercent = (percent: number) => {
    const newBet = (effectiveBalance * percent / 100);
    const rounded = Number(Math.max(0.01, newBet).toFixed(4));
    setBetAmount(rounded);
    setBetInput(rounded.toFixed(4));
  };

  const handleBetInputChange = (val: string) => {
    setBetInput(val);
    if (val === '') {
      setBetAmount(0);
      return;
    }
    const parsed = parseFloat(val);
    if (isNaN(parsed)) return;
    const clamped = Math.max(0, Math.min(effectiveBalance, parsed));
    setBetAmount(Number(clamped.toFixed(4)));
  };

  const handleBetInputBlur = () => {
    const minimum = 0.01;
    const normalized = Math.max(minimum, Math.min(effectiveBalance, betAmount));
    setBetAmount(normalized);
    setBetInput(normalized.toFixed(4));
  };

  // Spin the wheel
  const spinWheel = useCallback(async () => {
    if (isSpinning || bets.length === 0) return;
    if (!wallet.connected || !wallet.publicKey) {
      navigate('/');
      return;
    }

    if (totalBet > effectiveBalance) return;

    setIsSpinning(true);
    setWinningNumber(null);
    setLastWin(0);
    setShowWinAnimation(false);
    setShowLossAnimation(false);

    // Deduct bet
    try {
      const house = new PublicKey("ATMeXPi4txKPXgCZHy2r3mUM7aVXgm6LR8MSN2U3mGEy");
      if (wallet.publicKey && wallet.signTransaction) {
        await requestSolTransferToRecipient({
          connection,
          wallet: wallet as any,
          recipient: house,
          solAmount: totalBet,
          actuallySend: true,
        });
      }
    } catch (e) {
      setIsSpinning(false);
      return;
    }

    // Scroll to top to show the wheel animation
    document.querySelector('.roulette-page')?.scrollTo({ top: 0, behavior: 'smooth' });

    // Update stats
    setGameStats(prev => ({
      ...prev,
      totalSpins: prev.totalSpins + 1,
      totalWagered: prev.totalWagered + totalBet,
    }));

    playHit();

    // Play spin sound
    try {
      spinAudio.currentTime = 0;
      await spinAudio.play();
    } catch {}

    // Generate winning number
    const winNum = Math.floor(Math.random() * 37); // 0-36

    // Calculate wheel rotation to align winning number with pointer (at top, 0 degrees)
    // The pointer is fixed at the top, so we need to rotate the wheel so the winning number is at the top
    const numberIndex = ROULETTE_NUMBERS.indexOf(winNum);
    const degreesPerNumber = 360 / 37;
    
    // Calculate the angle where the winning number's center is located
    // Each number occupies a segment starting at (index * degreesPerNumber)
    // The center of the segment is at (index * degreesPerNumber + degreesPerNumber / 2)
    const numberCenterAngle = numberIndex * degreesPerNumber + (degreesPerNumber / 2);
    
    // To move this number's center to the top (0 degrees), we need to rotate the wheel
    // Since the wheel rotates clockwise, and we want the number at 0 degrees:
    // We rotate by (360 - numberCenterAngle) to bring it to the top
    const targetOffset = (360 - numberCenterAngle) % 360;
    
    // Add multiple full rotations for spin effect
    const baseRotation = wheelRotation % 360;
    const fullRotations = 5 + Math.random() * 3; // 5-8 full rotations
    // Calculate final rotation: current + full spins + offset to land on target
    const finalRotation = baseRotation + (fullRotations * 360) + targetOffset;

    // Animate wheel spin
    const startRotation = wheelRotation;
    const rotationDiff = finalRotation - startRotation;
    const duration = 4000; // 4 seconds
    const startTime = Date.now();

    const animate = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      
      // Easing function for deceleration
      const easeOut = 1 - Math.pow(1 - progress, 3);
      const currentRotation = startRotation + (rotationDiff * easeOut);
      
      setWheelRotation(currentRotation);

      if (progress < 1) {
        animationFrameRef.current = requestAnimationFrame(animate);
      } else {
        // Wheel stopped
        setWheelRotation(finalRotation);
        setWinningNumber(winNum);
        spinAudio.pause();
        spinAudio.currentTime = 0;

        // Calculate wins
        let totalWin = 0;
        bets.forEach(bet => {
          const isWin = bet.numbers.includes(winNum);
          if (isWin) {
            const payout = BET_PAYOUTS[bet.type];
            totalWin += bet.amount * (payout + 1); // +1 to return original bet
          }
        });

        setLastWin(totalWin);

        if (totalWin > 0) {
          setUnclaimed(prev => prev + totalWin);
          setShowWinAnimation(true);
          setTimeout(() => setShowWinAnimation(false), 3000);

          try {
            if (totalWin >= totalBet * 10) {
              winAudio.currentTime = 0;
              winAudio.play();
            } else {
              winAudio.currentTime = 0;
              winAudio.play();
            }
          } catch {}

          setGameStats(prev => ({
            ...prev,
            totalWins: prev.totalWins + 1,
            totalWon: prev.totalWon + totalWin,
            biggestWin: Math.max(prev.biggestWin, totalWin),
          }));

          updateLuckProgress(Math.min(2, totalWin / totalBet * 0.1));
        } else {
          setShowLossAnimation(true);
          setTimeout(() => setShowLossAnimation(false), 3000);

          try {
            loseAudio.currentTime = 0;
            loseAudio.play();
          } catch {}

          updateLuckProgress(-0.5);
        }

        setIsSpinning(false);
      }
    };

    animate();
  }, [isSpinning, bets, totalBet, effectiveBalance, wallet, connection, playHit, spinAudio, winAudio, loseAudio, updateLuckProgress, wheelRotation, navigate]);

  // Cleanup animation on unmount
  useEffect(() => {
    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, []);

  // Get number color
  const getNumberColor = (num: number): 'green' | 'red' | 'black' => {
    if (num === 0) return 'green';
    return RED_NUMBERS.includes(num) ? 'red' : 'black';
  };

  // Calculate which number is currently under the pointer (at top, 0 degrees)
  // The pointer is fixed at the top, so we need to find which number segment is at 0 degrees
  const getNumberAtPointer = (rotation: number): number => {
    // Normalize rotation to 0-360
    const normalizedRotation = ((rotation % 360) + 360) % 360;
    
    // The wheel rotates clockwise
    // Each number occupies 360/37 degrees
    const degreesPerNumber = 360 / 37;
    
    // To find which number is at the top (0 degrees) after rotation:
    // We need to work backwards from the rotation
    // The wheel image likely has 0 at a specific position (let's assume it starts at top)
    // When the wheel rotates clockwise by R degrees, the number that was at angle A is now at angle (A - R)
    // So to find what's at 0 degrees: we need the number that was at angle R
    // But we need to account for the initial position of 0 in the image
    
    // Assuming the wheel image has 0 at the top initially (0 degrees)
    // After rotating by R degrees clockwise, the number at the top is:
    // Find which segment contains the angle (360 - normalizedRotation)
    const angleAtTop = (360 - normalizedRotation) % 360;
    const segmentIndex = Math.floor(angleAtTop / degreesPerNumber);
    const actualIndex = segmentIndex % 37;
    
    return ROULETTE_NUMBERS[actualIndex];
  };

  // Get current number at pointer (for display during spin)
  const currentNumberAtPointer = isSpinning ? getNumberAtPointer(wheelRotation) : (winningNumber ?? null);

  const hasStraightBet = (num: number) => bets.some(b => b.type === 'straight' && b.numbers.includes(num));

  return (
    <div className={`roulette-page ${isMobile ? 'mobile' : 'desktop'}`}>
      {/* Background */}
      <div className="roulette-bg">
        <img src="/scenes/casino_scene.png" alt="Casino" />
        <div className="roulette-overlay" />
      </div>

      {/* Header */}
      <div className="roulette-header">
        <button className="back-btn" onClick={() => navigate('/casino')}>
          ←
        </button>
        
        <div className="header-center">
          <span className="game-title">🎰 ROULETTE</span>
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
          {winningNumber !== null && (
            <div className="balance-display last-number">
              <span className="label">Last:</span>
              <span className={`value number-${getNumberColor(winningNumber)}`}>
                {winningNumber}
              </span>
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
            className={`icon-btn ${showRules ? 'active' : ''}`}
            onClick={() => setShowRules(!showRules)}
            title="Rules"
          >
            📜
          </button>
        </div>
      </div>

      {/* Main Game Area */}
      <div className="roulette-game-area">
        {/* Roulette Wheel */}
        <div className="wheel-container">
          {/* Fixed Pointer - Always at the top */}
          <div className="wheel-pointer">
            <div className="pointer-arrow"></div>
            <div className="pointer-base"></div>
            {currentNumberAtPointer !== null && (
              <div className={`pointer-number number-${getNumberColor(currentNumberAtPointer)}`}>
                {currentNumberAtPointer}
              </div>
            )}
          </div>
          
          <div
            ref={wheelRef}
            className="roulette-wheel"
            style={{ transform: `rotate(${wheelRotation}deg)` }}
          >
            <img
              src="/assets/roulette-wheel-transparent.webp"
              alt="Roulette Wheel"
              className="wheel-image"
            />
          </div>
          {isSpinning && <div className="spinning-overlay">SPINNING...</div>}
        </div>

        {/* Betting Table */}
        <div className="betting-table-container">
          <div className="betting-table">
            {/* Number Grid - Roulette Table Layout */}
            <div className="number-grid">
              {/* Zero at top - horizontal */}
              <div
                className={`number-cell zero ${hasStraightBet(0) ? 'selected' : ''} ${winningNumber === 0 ? 'winning' : ''}`}
                onClick={() => placeBet('straight', [0])}
              >
                <span className="number-text">0</span>
                {bets.filter(b => b.type === 'straight' && b.numbers.includes(0)).length > 0 && (
                  <div className="bet-chip">
                    {bets
                      .filter(b => b.type === 'straight' && b.numbers.includes(0))
                      .reduce((sum, b) => sum + b.amount, 0)
                      .toFixed(2)}
                  </div>
                )}
              </div>
              
              {/* Numbers 1-36 arranged horizontally */}
              <div className="numbers-row">
                {Array.from({ length: 36 }, (_, i) => i + 1).map(num => {
                const color = getNumberColor(num);
                const isSelected = hasStraightBet(num);
                return (
                    <div
                      key={num}
                    className={`number-cell ${color} ${isSelected ? 'selected' : ''} ${winningNumber === num ? 'winning' : ''}`}
                      onClick={() => placeBet('straight', [num])}
                    >
                      <span className="number-text">{num}</span>
                      {bets.filter(b => b.type === 'straight' && b.numbers.includes(num)).length > 0 && (
                        <div className="bet-chip">
                          {bets
                            .filter(b => b.type === 'straight' && b.numbers.includes(num))
                            .reduce((sum, b) => sum + b.amount, 0)
                            .toFixed(2)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Outside Bets */}
            <div className="outside-bets">
              <div className="outside-bet-row">
                <button
                  className="outside-bet red-bet"
                  onClick={() => placeBet('red', RED_NUMBERS)}
                >
                  RED
                  {bets.filter(b => b.type === 'red').length > 0 && (
                    <div className="bet-chip">
                      {bets.filter(b => b.type === 'red').reduce((sum, b) => sum + b.amount, 0).toFixed(2)}
                    </div>
                  )}
                </button>
                <button
                  className="outside-bet black-bet"
                  onClick={() => placeBet('black', Array.from({ length: 36 }, (_, i) => i + 1).filter(n => !RED_NUMBERS.includes(n)))}
                >
                  BLACK
                  {bets.filter(b => b.type === 'black').length > 0 && (
                    <div className="bet-chip">
                      {bets.filter(b => b.type === 'black').reduce((sum, b) => sum + b.amount, 0).toFixed(2)}
                    </div>
                  )}
                </button>
                <button
                  className="outside-bet even-bet"
                  onClick={() => placeBet('even', Array.from({ length: 36 }, (_, i) => i + 1).filter(n => n % 2 === 0))}
                >
                  EVEN
                  {bets.filter(b => b.type === 'even').length > 0 && (
                    <div className="bet-chip">
                      {bets.filter(b => b.type === 'even').reduce((sum, b) => sum + b.amount, 0).toFixed(2)}
                    </div>
                  )}
                </button>
                <button
                  className="outside-bet odd-bet"
                  onClick={() => placeBet('odd', Array.from({ length: 36 }, (_, i) => i + 1).filter(n => n % 2 === 1))}
                >
                  ODD
                  {bets.filter(b => b.type === 'odd').length > 0 && (
                    <div className="bet-chip">
                      {bets.filter(b => b.type === 'odd').reduce((sum, b) => sum + b.amount, 0).toFixed(2)}
                    </div>
                  )}
                </button>
                <button
                  className="outside-bet low-bet"
                  onClick={() => placeBet('low', Array.from({ length: 18 }, (_, i) => i + 1))}
                >
                  1-18
                  {bets.filter(b => b.type === 'low').length > 0 && (
                    <div className="bet-chip">
                      {bets.filter(b => b.type === 'low').reduce((sum, b) => sum + b.amount, 0).toFixed(2)}
                    </div>
                  )}
                </button>
                <button
                  className="outside-bet high-bet"
                  onClick={() => placeBet('high', Array.from({ length: 18 }, (_, i) => i + 19))}
                >
                  19-36
                  {bets.filter(b => b.type === 'high').length > 0 && (
                    <div className="bet-chip">
                      {bets.filter(b => b.type === 'high').reduce((sum, b) => sum + b.amount, 0).toFixed(2)}
                    </div>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Control Panel */}
        <div className="control-panel">
          {/* Bet Amount Controls */}
          <div className="bet-controls">
            <div className="bet-row">
              <label>
                Bet Amount:
                <div className="bet-subtext">Minimum bet amount 0.01 SOL</div>
              </label>
              <div className="bet-input-group">
                <button className="bet-btn-small" onClick={() => adjustBet(-0.01)} disabled={isSpinning}>
                  −
                </button>
                <input
                  type="number"
                  className="bet-input"
                  value={betInput}
                  onChange={(e) => handleBetInputChange(e.target.value)}
                  onBlur={handleBetInputBlur}
                  disabled={isSpinning}
                  step="0.01"
                  min="0.01"
                  max={effectiveBalance}
                  placeholder="0.01"
                />
                <button
                  className="bet-btn-small"
                  onClick={() => {
                    setBetAmount(0.01);
                    setBetInput('0.01');
                  }}
                  disabled={isSpinning}
                  title="Clear to minimum"
                >
                  C
                </button>
                <button className="bet-btn-small" onClick={() => adjustBet(0.01)} disabled={isSpinning}>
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
          {/* <div className="quick-bet-buttons">
            <button className="quick-bet" onClick={() => setBetPercent(5)} disabled={isSpinning}>
              5%
            </button>
            <button className="quick-bet" onClick={() => setBetPercent(10)} disabled={isSpinning}>
              10%
            </button>
            <button className="quick-bet" onClick={() => setBetPercent(25)} disabled={isSpinning}>
              25%
            </button>
            <button className="quick-bet" onClick={() => setBetPercent(50)} disabled={isSpinning}>
              50%
            </button>
            <button className="quick-bet" onClick={() => setBetAmount(Math.min(currentBalance, 1))} disabled={isSpinning}>
              MAX
            </button>
          </div> */}

          {/* Action Buttons */}
          <div className="action-buttons">
            <button
              className={`spin-btn ${!canSpin ? 'disabled' : ''} ${isSpinning ? 'spinning' : ''}`}
              onClick={spinWheel}
              disabled={!canSpin}
            >
              {isSpinning ? 'SPINNING...' : 'SPIN'}
            </button>
            <button
              className="clear-btn"
              onClick={clearBets}
              disabled={isSpinning || bets.length === 0}
            >
              CLEAR BETS
            </button>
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

          {/* Win Display */}
          {lastWin > 0 && (
            <div className="win-display">
              <div className="win-amount">WIN: {lastWin.toFixed(4)} SOL</div>
            </div>
          )}

          {/* Bet History */}
          {bets.length > 0 && (
            <div className="bet-history">
              <div className="bet-history-title">Active Bets ({bets.length})</div>
              <div className="bet-history-list">
                {bets.map(bet => (
                  <div key={bet.id} className="bet-history-item">
                    <span className="bet-info">
                      {bet.type.toUpperCase()}: {bet.numbers.join(', ')}
                    </span>
                    <span className="bet-amount">{bet.amount.toFixed(4)} SOL</span>
                    <button
                      className="remove-bet-btn"
                      onClick={() => removeBet(bet.id)}
                      disabled={isSpinning}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modals */}
      {showPaytable && (
        <div className="modal-overlay" onClick={() => setShowPaytable(false)}>
          <div className="modal-content paytable-modal" onClick={e => e.stopPropagation()}>
            <h2>📊 PAYTABLE</h2>
            <div className="paytable-content">
              <table className="paytable-table">
                <thead>
                  <tr>
                    <th>Bet Type</th>
                    <th>Payout</th>
                    <th>Description</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Straight</td>
                    <td>35:1</td>
                    <td>Single number</td>
                  </tr>
                  <tr>
                    <td>Split</td>
                    <td>17:1</td>
                    <td>Two adjacent numbers</td>
                  </tr>
                  <tr>
                    <td>Street</td>
                    <td>11:1</td>
                    <td>Three numbers in a row</td>
                  </tr>
                  <tr>
                    <td>Corner</td>
                    <td>8:1</td>
                    <td>Four numbers forming a square</td>
                  </tr>
                  <tr>
                    <td>Line</td>
                    <td>5:1</td>
                    <td>Six numbers in two adjacent rows</td>
                  </tr>
                  <tr>
                    <td>Column/Dozen</td>
                    <td>2:1</td>
                    <td>12 numbers</td>
                  </tr>
                  <tr>
                    <td>Red/Black/Even/Odd/Low/High</td>
                    <td>1:1</td>
                    <td>18 numbers</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <button className="modal-close" onClick={() => setShowPaytable(false)}>CLOSE</button>
          </div>
        </div>
      )}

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

      {showRules && (
        <div className="modal-overlay" onClick={() => setShowRules(false)}>
          <div className="modal-content rules-modal" onClick={e => e.stopPropagation()}>
            <h2>📜 GAME RULES</h2>
            <div className="rules-content">
              <ul>
                <li>Place bets by clicking on numbers or outside bet areas</li>
                <li>Set your bet amount using the controls</li>
                <li>You can place multiple bets before spinning</li>
                <li>Click SPIN to spin the wheel</li>
                <li>If the ball lands on your number(s), you win!</li>
                <li>Payouts vary by bet type (see Paytable)</li>
                <li>Winnings go to Unclaimed - press CASHOUT to claim</li>
                <li>Use CLEAR BETS to remove all placed bets</li>
              </ul>
            </div>
            <button className="modal-close" onClick={() => setShowRules(false)}>CLOSE</button>
          </div>
        </div>
      )}

      {/* Win/Loss Animations */}
      {showWinAnimation && lastWin > 0 && (
        <div className="big-win-celebration">
          <div className="big-win-text">WINNER!</div>
          <div className="big-win-amount">{lastWin.toFixed(4)} SOL</div>
        </div>
      )}

      {showLossAnimation && (
        <div className="try-again-celebration">
          <div className="try-again-text">TRY AGAIN!</div>
          <div className="try-again-subtext">Better luck next spin!</div>
        </div>
      )}
    </div>
  );
};

export default Roulette;

