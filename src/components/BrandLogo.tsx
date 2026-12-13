import React from 'react';

export const BrandLogo: React.FC = () => {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <img
        src="/assets/aistudio/hada_832e5086.png"
        alt="StraikFail"
        draggable={false}
        className="h-8 w-auto object-contain drop-shadow-[0_0_8px_rgba(255,255,255,0.2)]"
      />
      <span className="text-base sm:text-lg font-extrabold tracking-tight text-white">
        Straik<span className="text-[#00E5FF]">Fail</span>
      </span>
    </span>
  );
};


