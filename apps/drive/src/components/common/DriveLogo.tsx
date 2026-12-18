import React from 'react';

export const DriveLogoMark: React.FC<{ className?: string }> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
    <path
      d="M12.5 29.5h15.6c3.3 0 5.9-2.5 5.9-5.7 0-2.9-2.1-5.2-4.9-5.6-.7-4.3-4.4-7.5-8.9-7.5-4.1 0-7.6 2.7-8.6 6.5-2.6.5-4.6 2.8-4.6 5.6 0 3.7 2.5 6.7 5.5 6.7Z"
      fill="white"
    />
    <rect x="13" y="21.2" width="14" height="2.4" rx="1.2" fill="#0071E3" />
    <rect x="15.5" y="25" width="9" height="2.1" rx="1.05" fill="#38BDF8" />
  </svg>
);
