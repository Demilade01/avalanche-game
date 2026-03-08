import React from 'react';
import { ConnectButton } from '@rainbow-me/rainbowkit';

interface WalletModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const WalletModal: React.FC<WalletModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="wallet-modal-overlay" onClick={onClose}>
      <div className="wallet-modal" onClick={(e) => e.stopPropagation()}>
        <div className="wallet-modal-content">
          <div className="wallet-modal-header">
            <h2 className="wallet-modal-title">WALLET REQUIRED</h2>
            <button className="wallet-modal-close" onClick={onClose}>
              ✕
            </button>
          </div>

          <div className="wallet-modal-body">
            <div className="wallet-modal-icon">🔺</div>
            <p className="wallet-modal-message">
              Connect your Avalanche wallet to enter the realms.
            </p>
            <p className="wallet-modal-subtitle">
              Use MetaMask or Avalanche Core — make sure you're on the Fuji testnet.
            </p>
          </div>

          <div className="wallet-modal-footer">
            <ConnectButton.Custom>
              {({ openConnectModal }) => (
                <button
                  className="wallet-modal-connect-button"
                  onClick={() => { openConnectModal(); onClose(); }}
                >
                  CONNECT WALLET
                </button>
              )}
            </ConnectButton.Custom>
          </div>
        </div>
      </div>
    </div>
  );
};

export default WalletModal;