import React, { useId } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { ModalDialog } from '../ModalDialog';
import { GothicFrame } from '../GothicFrame';
import {
  GothicButton,
  GothicDivider,
  GothicIconButton,
} from '../GothicPrimitives';

export interface MediaCreditsModalProps {
  isOpen: boolean;
  onClose: () => void;
  imageUrl: string;
  imageAlt: string;
  imageContainerClassName?: string;
  metaLabel: string;
  title: string;
  subtitle?: string;
  author: string;
  authorLabel?: string;
  source: string;
  license: string;
  usageTerms?: string;
  sourceUrl: string;
  sourceLinkLabel: string;
  closeAriaLabel: string;
  maxWidthClassName?: string;
}

export const MediaCreditsModal: React.FC<MediaCreditsModalProps> = ({
  isOpen,
  onClose,
  imageUrl,
  imageAlt,
  imageContainerClassName = 'aspect-[16/10]',
  metaLabel,
  title,
  subtitle,
  author,
  authorLabel = 'Autoría:',
  source,
  license,
  usageTerms,
  sourceUrl,
  sourceLinkLabel,
  closeAriaLabel,
  maxWidthClassName = 'max-w-lg',
}) => {
  const titleId = useId();

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      titleId={titleId}
      contentClassName={`w-full ${maxWidthClassName} my-auto`}
    >
      <GothicFrame
        variant="escociaPanel"
        clipContent
        fill="var(--bg-surface)"
        stroke="var(--border-subtle)"
        strokeWidth={1.25}
        cornerRadius={14}
        className="w-full shadow-2xl"
        contentClassName="w-full"
      >
        <div className={`relative ${imageContainerClassName} bg-[#0F0F13]`}>
          <img
            src={imageUrl}
            alt={imageAlt}
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain bg-[#0F0F13]"
          />
          <GothicIconButton
            size="sm"
            tone="default"
            onClick={onClose}
            className="absolute top-5 right-5"
            aria-label={closeAriaLabel}
          >
            <X className="w-4 h-4" />
          </GothicIconButton>
        </div>

        <div className="p-6 space-y-3.5 text-xs">
          <div>
            <p className="text-[#00E5FF] font-mono text-[11px]">{metaLabel}</p>
            <h4
              id={titleId}
              className="font-display text-lg font-bold text-white mt-0.5"
            >
              {title}
            </h4>
            {subtitle && <p className="text-[#E5E5F0] mt-1">{subtitle}</p>}
          </div>

          <GothicDivider />

          <div className="space-y-1.5 text-[#E5E5F0]">
            <p>
              <span className="text-[#8B8B99]">{authorLabel}</span> {author}
            </p>
            <p>
              <span className="text-[#8B8B99]">Fuente:</span> {source}
            </p>
            <p>
              <span className="text-[#8B8B99]">Licencia:</span> {license}
            </p>
            {usageTerms && (
              <p className="text-[#8B8B99] leading-relaxed">{usageTerms}</p>
            )}
          </div>

          <GothicDivider />

          <div className="flex items-center justify-between gap-2">
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#00E5FF] hover:underline font-semibold inline-flex items-center gap-1"
            >
              <span>{sourceLinkLabel}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <GothicButton
              type="button"
              variant="secondary"
              size="xs"
              onClick={onClose}
            >
              Cerrar
            </GothicButton>
          </div>
        </div>
      </GothicFrame>
    </ModalDialog>
  );
};
