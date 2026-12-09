import React from 'react';
import { Button, ButtonText, HStack, Spinner } from '@ui';
import { TYPOGRAPHY } from '@constants/TYPOGRAPHY';

interface FormActionsProps {
  cancelText: string;
  confirmText?: string;
  submittingText?: string;
  isSubmitting?: boolean;
  /** Red confirm button (delete) */
  destructive?: boolean;
  onCancel: () => void;
  onConfirm?: () => void;
}

/** Cancel (outlined) + primary action, same markup as the Create User form footer. */
const FormActions: React.FC<FormActionsProps> = ({
  cancelText,
  confirmText,
  submittingText = 'Submitting...',
  isSubmitting,
  destructive,
  onCancel,
  onConfirm,
}) => (
  <HStack space="md" justifyContent="flex-end">
    <Button variant={'outlineghost' as any} onPress={onCancel} isDisabled={isSubmitting}>
      <ButtonText {...TYPOGRAPHY.bodySmall}>{cancelText}</ButtonText>
    </Button>
    {confirmText && onConfirm ? (
      <Button
        variant="solid"
        action={destructive ? 'negative' : 'primary'}
        onPress={onConfirm}
        isDisabled={isSubmitting}
      >
        {isSubmitting && <Spinner size="small" color="$white" mr="$2" />}
        <ButtonText color="$white" {...TYPOGRAPHY.bodySmall}>
          {isSubmitting ? submittingText : confirmText}
        </ButtonText>
      </Button>
    ) : null}
  </HStack>
);

export default FormActions;
