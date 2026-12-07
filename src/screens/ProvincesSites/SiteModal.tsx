import React, { useEffect, useMemo, useState } from 'react';
import Modal from '@components/ui/Modal';
import Select from '@components/ui/Inputs/Select';
import { Input, InputField, Text, Textarea, TextareaInput, VStack } from '@ui';
import { useLanguage } from '@contexts/LanguageContext';
import { LocationStatus, ProvinceRow, getLocationDetails } from '../../services/locationService';
import FormField, { ModalActions, inputBorder, modalChrome } from './FormField';
import { ModalMode } from './ProvinceModal';
import { ADDRESS_MAX_LENGTH, CODE_MAX_LENGTH, NAME_MAX_LENGTH, getCodeError } from './validation';

export interface SiteFormValues {
  provinceId: string;
  name: string;
  code: string;
  status: LocationStatus;
  address: string;
}

interface SiteModalProps {
  isOpen: boolean;
  mode: ModalMode;
  /** Required for edit / view */
  locationId?: string;
  provinces: ProvinceRow[];
  onClose: () => void;
  onSave: (values: SiteFormValues) => Promise<void>;
}

const SiteModal: React.FC<SiteModalProps> = ({ isOpen, mode, locationId, provinces, onClose, onSave }) => {
  const { t } = useLanguage();
  const isView = mode === 'view';
  const isCreate = mode === 'create';

  const [provinceId, setProvinceId] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<LocationStatus>('ACTIVE');
  const [address, setAddress] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [serverCodeError, setServerCodeError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setProvinceId('');
    setName('');
    setCode('');
    setStatus('ACTIVE');
    setAddress('');
    setSubmitted(false);
    setServerCodeError('');
    setLoadError(false);
    if (isCreate || !locationId) return;

    let cancelled = false;
    setIsLoading(true);
    getLocationDetails(locationId)
      .then(details => {
        if (cancelled) return;
        setProvinceId(details.provinceId);
        setName(details.name);
        setCode(details.code);
        setStatus(details.status);
        setAddress(details.address);
      })
      .catch(() => !cancelled && setLoadError(true))
      .finally(() => !cancelled && setIsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [isOpen, isCreate, locationId]);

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

  const provinceError = submitted && isCreate && !provinceId ? t('admin.locations.errors.provinceRequired', 'Province is required') : '';
  const nameError = submitted && !name.trim() ? t('admin.locations.errors.nameRequired', 'Name is required') : '';
  const codeErrorKey = submitted && isCreate ? getCodeError(code) : null;
  const codeError = (codeErrorKey ? t(codeErrorKey.key, codeErrorKey.fallback) : '') || serverCodeError;
  const busy = isSaving || isLoading;

  const handleSave = async () => {
    if (isLoading || loadError) return;
    setSubmitted(true);
    if (!name.trim() || (isCreate && (!provinceId || getCodeError(code)))) return;
    setIsSaving(true);
    setServerCodeError('');
    try {
      await onSave({ provinceId, name, code, status, address });
    } catch (error: any) {
      // Duplicate code: shown under the Code field (other errors are shown by the screen)
      if (error?.code === 'DUPLICATE_CODE') setServerCodeError(error.message);
    } finally {
      setIsSaving(false);
    }
  };

  const title = isCreate
    ? t('admin.locations.addSiteTitle', 'Add New Site')
    : isView
    ? t('admin.locations.viewSiteTitle', 'Site Details')
    : t('admin.locations.editSiteTitle', 'Edit Site');

  const confirmText = isView
    ? undefined
    : isCreate
    ? t('admin.locations.saveSite', 'Save Site')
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
          <FormField label={t('admin.locations.selectProvince', 'Select Province')} required={isCreate} error={provinceError}>
            <Select
              options={provinceOptions}
              value={provinceId}
              onChange={(value: string) => setProvinceId(value)}
              placeholder={t('admin.locations.selectProvincePlaceholder', 'Select province')}
              disabled={busy || !isCreate}
              isInvalid={!!provinceError}
            />
          </FormField>

          <FormField label={t('admin.locations.siteName', 'Site Name')} required={!isView} error={nameError}>
            <Input {...inputBorder} isDisabled={busy} isReadOnly={isView} isInvalid={!!nameError}>
              <InputField value={name} maxLength={NAME_MAX_LENGTH} onChangeText={setName} />
            </Input>
          </FormField>

          <FormField
            label={t('admin.locations.siteCode', 'Site Code')}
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

          <FormField label={t('admin.locations.status', 'Status')}>
            <Select
              options={statusOptions}
              value={status}
              onChange={(value: string) => setStatus(value as LocationStatus)}
              disabled={busy || isView}
            />
          </FormField>

          <FormField label={t('admin.locations.address', 'Address')}>
            <Textarea {...inputBorder} isDisabled={busy} isReadOnly={isView}>
              <TextareaInput
                value={address}
                maxLength={ADDRESS_MAX_LENGTH}
                placeholder={isView ? '' : t('admin.locations.optional', 'Optional')}
                onChangeText={setAddress}
              />
            </Textarea>
          </FormField>
        </VStack>
      )}
    </Modal>
  );
};

export default SiteModal;
