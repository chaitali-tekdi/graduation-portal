import React, { useEffect, useMemo, useState } from 'react';
import Modal from '@components/ui/Modal';
import Select from '@components/ui/Inputs/Select';
import { Input, InputField, Text, Textarea, TextareaInput, VStack } from '@ui';
import { useLanguage } from '@contexts/LanguageContext';
import { CreateSiteInput, LocationStatus, ProvinceRow } from '../../services/locationService';
import { ADDRESS_MAX_LENGTH, CODE_MAX_LENGTH, NAME_MAX_LENGTH, getCodeError } from './validation';

interface AddSiteModalProps {
  isOpen: boolean;
  onClose: () => void;
  provinces: ProvinceRow[];
  onSave: (data: CreateSiteInput) => Promise<void>;
}

const AddSiteModal: React.FC<AddSiteModalProps> = ({ isOpen, onClose, provinces, onSave }) => {
  const { t } = useLanguage();
  const [provinceId, setProvinceId] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<LocationStatus>('ACTIVE');
  const [address, setAddress] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setProvinceId('');
      setName('');
      setCode('');
      setStatus('ACTIVE');
      setAddress('');
      setSubmitted(false);
    }
  }, [isOpen]);

  const provinceOptions = useMemo(
    () => provinces.map(province => ({ value: province.id, label: province.name })),
    [provinces],
  );
  const statusOptions = useMemo(
    () => [
      { value: 'ACTIVE', label: t('admin.locations.statusActive', 'Active') },
      { value: 'INACTIVE', label: t('admin.locations.statusInactive', 'Inactive') },
    ],
    [t],
  );

  const provinceError = submitted && !provinceId ? t('admin.locations.errors.provinceRequired', 'Province is required') : '';
  const nameError = submitted && !name.trim() ? t('admin.locations.errors.nameRequired', 'Name is required') : '';
  const codeErrorKey = submitted ? getCodeError(code) : null;
  const codeError = codeErrorKey ? t(codeErrorKey.key, codeErrorKey.fallback) : '';

  const handleSave = async () => {
    setSubmitted(true);
    if (!provinceId || !name.trim() || getCodeError(code)) return;
    setIsSaving(true);
    try {
      await onSave({ provinceId, name, code, status, address });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSaving ? () => {} : onClose}
      size="md"
      headerTitle={t('admin.locations.addSiteTitle', 'Add New Site')}
      showCloseButton
      cancelButtonText={t('common.cancel')}
      confirmButtonText={t('admin.locations.saveSite', 'Save Site')}
      confirmLoading={isSaving}
      onCancel={onClose}
      onConfirm={handleSave}
    >
      <VStack space="md">
        <VStack space="xs">
          <Text fontSize="$sm" fontWeight="$medium" color="$textForeground">
            {t('admin.locations.selectProvince', 'Select Province')}
            <Text color="$error600"> *</Text>
          </Text>
          <Select
            options={provinceOptions}
            value={provinceId}
            onChange={(value: string) => setProvinceId(value)}
            placeholder={t('admin.locations.selectProvincePlaceholder', 'Select province')}
            disabled={isSaving}
            isInvalid={!!provinceError}
          />
          {!!provinceError && <Text fontSize="$xs" color="$error600">{provinceError}</Text>}
        </VStack>

        <VStack space="xs">
          <Text fontSize="$sm" fontWeight="$medium" color="$textForeground">
            {t('admin.locations.siteName', 'Site Name')}
            <Text color="$error600"> *</Text>
          </Text>
          <Input isDisabled={isSaving} isInvalid={!!nameError}>
            <InputField value={name} maxLength={NAME_MAX_LENGTH} onChangeText={setName} />
          </Input>
          {!!nameError && <Text fontSize="$xs" color="$error600">{nameError}</Text>}
        </VStack>

        <VStack space="xs">
          <Text fontSize="$sm" fontWeight="$medium" color="$textForeground">
            {t('admin.locations.siteCode', 'Site Code')}
            <Text color="$error600"> *</Text>
          </Text>
          <Input isDisabled={isSaving} isInvalid={!!codeError}>
            <InputField value={code} maxLength={CODE_MAX_LENGTH} autoCapitalize="characters" onChangeText={setCode} />
          </Input>
          {!!codeError && <Text fontSize="$xs" color="$error600">{codeError}</Text>}
        </VStack>

        <VStack space="xs">
          <Text fontSize="$sm" fontWeight="$medium" color="$textForeground">
            {t('admin.locations.status', 'Status')}
          </Text>
          <Select
            options={statusOptions}
            value={status}
            onChange={(value: string) => setStatus(value as LocationStatus)}
            disabled={isSaving}
          />
        </VStack>

        <VStack space="xs">
          <Text fontSize="$sm" fontWeight="$medium" color="$textForeground">
            {t('admin.locations.address', 'Address')}
          </Text>
          <Textarea isDisabled={isSaving}>
            <TextareaInput value={address} maxLength={ADDRESS_MAX_LENGTH} onChangeText={setAddress} />
          </Textarea>
        </VStack>
      </VStack>
    </Modal>
  );
};

export default AddSiteModal;
