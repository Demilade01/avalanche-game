import React, { useState } from 'react';
import { ConnectButton } from '@rainbow-me/rainbowkit';
import { useAccount } from 'wagmi';
import { useIsMobile } from '../hooks/use-is-mobile';
import { Avatar, AvatarFallback } from './ui/avatar';
import ProfileModal from './ProfileModal';

const WalletConnectButton: React.FC = () => {
  const { address, isConnected } = useAccount();
  const isMobile = useIsMobile();
  const [showProfileModal, setShowProfileModal] = useState(false);

  const truncateAddress = (addr: string) =>
    `${addr.slice(0, 4)}...${addr.slice(-4)}`;

  return (
    <>
      <div className="wallet-connect-container">
        {isConnected && address ? (
          <div className="wallet-profile-container">
            <ConnectButton.Custom>
              {({ openAccountModal }) => (
                <button className="wallet-connect-button" onClick={openAccountModal}>
                  <span className="wallet-address">
                    {truncateAddress(address)}
                  </span>
                </button>
              )}
            </ConnectButton.Custom>

            <button
              className="profile-avatar-button"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setShowProfileModal(true); }}
            >
              <Avatar className="profile-avatar">
                <AvatarFallback className="profile-avatar-fallback">
                  {address.slice(2, 4).toUpperCase()}
                </AvatarFallback>
              </Avatar>
            </button>
          </div>
        ) : (
          <ConnectButton.Custom>
            {({ openConnectModal }) => (
              <button className="wallet-connect-button" onClick={openConnectModal}>
                <span className="connect-text">CONNECT</span>
              </button>
            )}
          </ConnectButton.Custom>
        )}
      </div>

      <ProfileModal
        isOpen={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        profile={null}
        walletAddress={address || ''}
      />
    </>
  );
};

export default WalletConnectButton;