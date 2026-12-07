import React, { useEffect, useState } from 'react';
import Modal from '@components/ui/Modal';
import { Input, InputField, Text, Textarea, TextareaInput, VStack } from '@ui';
import { useLanguage } from '@contexts/LanguageContext';
import { getLocationDetails } from '../../services/locationService';
import FormField, { ModalActions, inputBorder, modalChrome } from './FormField';
import { CODE_MAX_LENGTH, DESCRIPTION_MAX_LENGTH, NAME_MAX_LENGTH, getCodeError } from './validation';

export type ModalMode = 'create' | 'edit' | 'view';

export interface ProvinceFormValues {
  name: string;
  code: string;
  description: string;
}

interface ProvinceModalProps {
  isOpen: boolean;
  mode: ModalMode;
  /** Required for edit / view */
  locationId?: string;
  onClose: () => void;
  onSave: (values: ProvinceFormValues) => Promise<void>;
}

const ProvinceModal: React.FC<ProvinceModalProps> = ({ isOpen, mode, locationId, onClose, onSave }) => {
  const { t } = useLanguage();
  const isView = mode === 'view';
  const isCreate = mode === 'create';

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [serverCodeError, setServerCodeError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setCode('');
    setDescription('');
    setSubmitted(false);
    setServerCodeError('');
    setLoadError(false);
    if (isCreate || !locationId) return;

    let cancelled = false;
    setIsLoading(true);
    getLocationDetails(locationId)
      .then(details => {
        if (cancelled) return;
        setName(details.name);
        setCode(details.code);
        setDescription(details.description);
      })
      .catch(() => !cancelled && setLoadError(true))
      .finally(() => !cancelled && setIsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [isOpen, isCreate, locationId]);

  const nameError = submitted && !name.trim() ? t('admin.locations.errors.nameRequired', 'Name is required') : '';
  const codeErrorKey = submitted && isCreate ? getCodeError(code) : null;
  const codeError = (codeErrorKey ? t(codeErrorKey.key, codeErrorKey.fallback) : '') || serverCodeError;
  const busy = isSaving || isLoading;

  const handleSave = async () => {
    if (isLoading || loadError) return;
    setSubmitted(true);
    if (!name.trim() || (isCreate && getCodeError(code))) return;
    setIsSaving(true);
    setServerCodeError('');
    try {
      await onSave({ name, code, description });
    } catch (error: any) {
      // Duplicate code: shown under the Code field (other errors are shown by the screen)
      if (error?.code === 'DUPLICATE_CODE') setServerCodeError(error.message);
    } finally {
      setIsSaving(false);
    }
  };

  const title = isCreate
    ? t('admin.locations.addProvinceTitle', 'Add New Province')
    : isView
    ? t('admin.locations.viewProvinceTitle', 'Province Details')
    : t('admin.locations.editProvinceTitle', 'Edit Province');

  const confirmText = isView
    ? undefined
    : isCreate
    ? t('admin.locations.saveProvince', 'Save Province')
    : t('admin.locations.saveChanges', 'Save Changes');

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSaving ? () => {} : onClose}
      size="md"
      maxWidth={440}
      headerTitle={title}
      showCloseButton
      {...modalChrome}
      footerContent={
        <ModalActions
          cancelText={isView ? t('common.close', 'Close') : t('common.cancel')}
          confirmText={confirmText}
          loading={isSaving}
          disabled={isLoading || loadError}
          onCancel={onClose}
          onConfirm={handleSave}
        />
      }
    >
      {loadError ? (
        <Text fontSize="$sm" color="$error600">
          {t('admin.locations.loadDetailsError', 'Could not load the details. Please close and try again.')}
        </Text>
      ) : (
        <VStack space="md">
          <FormField label={t('admin.locations.provinceName', 'Province Name')} required={!isView} error={nameError}>
            <Input {...inputBorder} isDisabled={busy} isReadOnly={isView} isInvalid={!!nameError}>
              <InputField value={name} maxLength={NAME_MAX_LENGTH} onChangeText={setName} />
            </Input>
          </FormField>

          <FormField
            label={t('admin.locations.provinceCode', 'Province Code')}
            required={isCreate}
            error={codeError}
            helper={!isCreate ? t('admin.locations.codeLocked', 'The code cannot be changed.') : undefined}
          >
            <Input {...inputBorder} isDisabled={busy || !isCreate} isInvalid={!!codeError}>
              <InputField
                value={code}
                maxLength={CODE_MAX_LENGTH}
                autoCapitalize="characters"
                onChangeText={(value: string) => {
                  setCode(value);
                  if (serverCodeError) setServerCodeError('');
                }}
              />
            </Input>
          </FormField>

          <FormField label={t('admin.locations.description', 'Description')}>
            <Textarea {...inputBorder} isDisabled={busy} isReadOnly={isView}>
              <TextareaInput
                value={description}
                maxLength={DESCRIPTION_MAX_LENGTH}
                placeholder={isView ? '' : t('admin.locations.optional', 'Optional')}
                onChangeText={setDescription}
              />
            </Textarea>
          </FormField>
        </VStack>
      )}
    </Modal>
  );
};

export default ProvinceModal;
