import React, { useEffect, useState } from 'react';
import Modal from '@components/ui/Modal';
import { Input, InputField, Text, Textarea, TextareaInput, VStack } from '@ui';
import { useLanguage } from '@contexts/LanguageContext';
import { CreateProvinceInput } from '../../services/locationService';
import { CODE_MAX_LENGTH, DESCRIPTION_MAX_LENGTH, NAME_MAX_LENGTH, getCodeError } from './validation';

interface AddProvinceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: CreateProvinceInput) => Promise<void>;
}

const AddProvinceModal: React.FC<AddProvinceModalProps> = ({ isOpen, onClose, onSave }) => {
  const { t } = useLanguage();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setCode('');
      setDescription('');
      setSubmitted(false);
    }
  }, [isOpen]);

  const nameError = submitted && !name.trim() ? t('admin.locations.errors.nameRequired', 'Name is required') : '';
  const codeErrorKey = submitted ? getCodeError(code) : null;
  const codeError = codeErrorKey ? t(codeErrorKey.key, codeErrorKey.fallback) : '';

  const handleSave = async () => {
    setSubmitted(true);
    if (!name.trim() || getCodeError(code)) return;
    setIsSaving(true);
    try {
      await onSave({ name, code, description });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSaving ? () => {} : onClose}
      size="md"
      headerTitle={t('admin.locations.addProvinceTitle', 'Add New Province')}
      showCloseButton
      cancelButtonText={t('common.cancel')}
      confirmButtonText={t('admin.locations.saveProvince', 'Save Province')}
      confirmLoading={isSaving}
      onCancel={onClose}
      onConfirm={handleSave}
    >
      <VStack space="md">
        <VStack space="xs">
          <Text fontSize="$sm" fontWeight="$medium" color="$textForeground">
            {t('admin.locations.provinceName', 'Province Name')}
            <Text color="$error600"> *</Text>
          </Text>
          <Input isDisabled={isSaving} isInvalid={!!nameError}>
            <InputField value={name} maxLength={NAME_MAX_LENGTH} onChangeText={setName} />
          </Input>
          {!!nameError && <Text fontSize="$xs" color="$error600">{nameError}</Text>}
        </VStack>

        <VStack space="xs">
          <Text fontSize="$sm" fontWeight="$medium" color="$textForeground">
            {t('admin.locations.provinceCode', 'Province Code')}
            <Text color="$error600"> *</Text>
          </Text>
          <Input isDisabled={isSaving} isInvalid={!!codeError}>
            <InputField value={code} maxLength={CODE_MAX_LENGTH} autoCapitalize="characters" onChangeText={setCode} />
          </Input>
          {!!codeError && <Text fontSize="$xs" color="$error600">{codeError}</Text>}
        </VStack>

        <VStack space="xs">
          <Text fontSize="$sm" fontWeight="$medium" color="$textForeground">
            {t('admin.locations.description', 'Description')}
          </Text>
          <Textarea isDisabled={isSaving}>
            <TextareaInput
              value={description}
              maxLength={DESCRIPTION_MAX_LENGTH}
              placeholder={t('admin.locations.optional', 'Optional')}
              onChangeText={setDescription}
            />
          </Textarea>
        </VStack>
      </VStack>
    </Modal>
  );
};

export default AddProvinceModal;
