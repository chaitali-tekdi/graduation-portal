import React, { useEffect, useState } from 'react';
import Modal from '@components/ui/Modal';
import { Text } from '@ui';
import { useLanguage } from '@contexts/LanguageContext';
import { getAssignedUserCount } from '../../services/locationService';
import { theme } from '@config/theme';
import { ModalActions, modalChrome } from './FormField';

export interface DeleteTarget {
  kind: 'province' | 'site';
  id: string;
  name: string;
  /** Number of sites under the province (provinces only) */
  totalSites?: number;
}

interface DeleteLocationModalProps {
  target: DeleteTarget | null;
  onClose: () => void;
  onConfirm: (target: DeleteTarget) => Promise<void>;
}

const DeleteLocationModal: React.FC<DeleteLocationModalProps> = ({ target, onClose, onConfirm }) => {
  const { t } = useLanguage();
  const [checking, setChecking] = useState(false);
  const [blockedReason, setBlockedReason] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    setBlockedReason('');
    if (!target) return;
    if (target.kind === 'province' && (target.totalSites ?? 0) > 0) {
      setBlockedReason(
        t('admin.locations.delete.hasSites', 'This province still has sites. Delete or move its sites first.'),
      );
      return;
    }
    let cancelled = false;
    setChecking(true);
    getAssignedUserCount(target.kind, target.id)
      .then(count => {
        if (!cancelled && count > 0) {
          setBlockedReason(
            t('admin.locations.delete.hasUsers', 'Users are assigned to this location, so it cannot be deleted.'),
          );
        }
      })
      // Fail closed: if the safety check cannot run, do not allow deletion
      .catch(() => {
        if (!cancelled) {
          setBlockedReason(t('admin.locations.delete.checkFailed', 'Could not verify assigned users. Please try again.'));
        }
      })
      .finally(() => !cancelled && setChecking(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  const handleConfirm = async () => {
    if (!target || checking || blockedReason) return;
    setIsDeleting(true);
    try {
      await onConfirm(target);
    } finally {
      setIsDeleting(false);
    }
  };

  const blocked = !!blockedReason;

  return (
    <Modal
      isOpen={!!target}
      onClose={isDeleting ? () => {} : onClose}
      size="md"
      maxWidth={440}
      headerTitle={
        target?.kind === 'site'
          ? t('admin.locations.delete.siteTitle', 'Delete Site')
          : t('admin.locations.delete.provinceTitle', 'Delete Province')
      }
      showCloseButton
      {...modalChrome}
      footerContent={
        <ModalActions
          cancelText={blocked ? t('common.close', 'Close') : t('common.cancel')}
          confirmText={blocked ? undefined : t('common.delete', 'Delete')}
          confirmColor={theme.tokens.colors.error600}
          loading={isDeleting || checking}
          onCancel={onClose}
          onConfirm={handleConfirm}
        />
      }
    >
      <Text fontSize="$sm" color={blocked ? '$error600' : '$textForeground'}>
        {blocked
          ? blockedReason
          : t('admin.locations.delete.confirm', {
              name: target?.name ?? '',
            })}
      </Text>
    </Modal>
  );
};

export default DeleteLocationModal;
