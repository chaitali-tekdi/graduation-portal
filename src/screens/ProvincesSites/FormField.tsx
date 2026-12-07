import React from 'react';
import { Button, ButtonText, HStack, Text, VStack } from '@ui';
import { TYPOGRAPHY } from '@constants/TYPOGRAPHY';
import { theme } from '@config/theme';

/**
 * Header / footer divider lines and compact spacing for the Province and Site modals
 * (matches the reference: a rule under the title and above the Cancel / Save row).
 */
export const modalChrome = {
  headerProps: { borderBottomWidth: 1, borderColor: '$borderLight200', padding: '$5', paddingBottom: '$4' },
  bodyProps: { paddingHorizontal: '$5', paddingTop: '$5', paddingBottom: '$5' },
  footerProps: { borderTopWidth: 1, borderColor: '$borderLight200', padding: '$4', paddingHorizontal: '$5' },
} as const;

/** Bordered inputs with consistent radius, shared by every field in the modals. */
export const inputBorder = { borderColor: '$borderLight300', borderRadius: '$md', borderWidth: 1 } as const;

interface ModalActionsProps {
  cancelText: string;
  confirmText?: string;
  confirmColor?: string;
  loading?: boolean;
  disabled?: boolean;
  onCancel: () => void;
  onConfirm?: () => void;
}

/** Right-aligned Cancel (outlined) + confirm (filled) buttons, as in the reference. */
export const ModalActions: React.FC<ModalActionsProps> = ({
  cancelText,
  confirmText,
  confirmColor = theme.tokens.colors.primary500,
  loading,
  disabled,
  onCancel,
  onConfirm,
}) => (
  <HStack space="sm" width="$full" justifyContent="flex-end">
    <Button
      variant={'outline' as any}
      action="secondary"
      borderColor="$borderLight300"
      bg="$white"
      onPress={onCancel}
      isDisabled={loading}
    >
      <ButtonText {...TYPOGRAPHY.button} color={theme.tokens.colors.textPrimary}>
        {cancelText}
      </ButtonText>
    </Button>
    {confirmText && onConfirm ? (
      <Button bg={confirmColor} $hover-bg={confirmColor} onPress={onConfirm} isDisabled={loading || disabled}>
        <ButtonText {...TYPOGRAPHY.button} color={theme.tokens.colors.modalBackground}>
          {confirmText}
        </ButtonText>
      </Button>
    ) : null}
  </HStack>
);

interface FormFieldProps {
  label: string;
  required?: boolean;
  error?: string;
  helper?: string;
  children: React.ReactNode;
}

/** Label + control + error/helper line shared by the Province and Site modals. */
const FormField: React.FC<FormFieldProps> = ({ label, required, error, helper, children }) => (
  <VStack space="xs">
    <Text fontSize="$sm" fontWeight="$medium" color="$textForeground" lineHeight="$sm">
      {label}
      {required ? <Text color="$error600"> *</Text> : null}
    </Text>
    {children}
    {error ? (
      <Text fontSize="$xs" color="$error600">
        {error}
      </Text>
    ) : helper ? (
      <Text fontSize="$xs" color="$textMutedForeground">
        {helper}
      </Text>
    ) : null}
  </VStack>
);

export default FormField;
