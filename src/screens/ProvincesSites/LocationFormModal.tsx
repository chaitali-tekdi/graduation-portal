import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Text, VStack } from '@ui';
import SchemaFormRenderer, { validateSchema } from '@components/SchemaFormRenderer';
import { INPUT_STYLE } from '@constants/CREATE_USER_FORM_SCHEMA';
import { useLanguage } from '@contexts/LanguageContext';
import { LocationStatus, ProvinceRow, getLocationDetails } from '../../services/locationService';
import FormActions from './FormActions';
import { getProvinceSchema, getSiteSchema } from './schemas';

export type ModalMode = 'create' | 'edit' | 'view';

export interface LocationFormValues {
  name: string;
  code: string;
  provinceId: string;
  status: LocationStatus;
}

interface LocationFormModalProps {
  kind: 'province' | 'site';
  isOpen: boolean;
  mode: ModalMode;
  /** Required for edit / view */
  locationId?: string;
  provinces: ProvinceRow[];
  onClose: () => void;
  /** Rejects with `error.code === 'DUPLICATE_CODE'` to show the message under the code field */
  onSave: (values: LocationFormValues) => Promise<void>;
}

const EMPTY: Record<string, string> = { name: '', code: '', provinceId: '', status: 'ACTIVE' };

/** One modal for Province / Site, built like the Create User form (SchemaFormRenderer + in-body Cancel / Save). */
const LocationFormModal: React.FC<LocationFormModalProps> = ({
  kind,
  isOpen,
  mode,
  locationId,
  provinces,
  onClose,
  onSave,
}) => {
  const { t } = useLanguage();
  const isCreate = mode === 'create';
  const isView = mode === 'view';
  const isSite = kind === 'site';

  const [values, setValues] = useState<Record<string, string>>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const firstFieldRef = useRef<any>(null);

  const schema = useMemo(() => (isSite ? getSiteSchema(isCreate) : getProvinceSchema(isCreate)), [isSite, isCreate]);
  const optionsMap = useMemo(
    () => ({
      provinces: provinces.map(province => ({ value: province.id, label: province.name })),
      status: [
        { value: 'ACTIVE', label: t('admin.locations.statusActive', 'Active') },
        { value: 'INACTIVE', label: t('admin.locations.statusInactive', 'Inactive') },
      ],
    }),
    [provinces, t],
  );

  // The renderer looks labels up under the Create User namespace; point them at the locations form instead
  const formT = useCallback(
    (key: string, fallback?: string) => {
      const prefix = 'admin.users.createUser.';
      return key.startsWith(prefix) ? t(`admin.locations.form.${key.slice(prefix.length)}`, fallback) : t(key, fallback);
    },
    [t],
  );

  useEffect(() => {
    if (!isOpen) return;
    setValues(EMPTY);
    setErrors({});
    setLoadError(false);
    setIsSubmitting(false);
    if (isCreate || !locationId) return;

    let cancelled = false;
    getLocationDetails(locationId)
      .then(details => {
        if (cancelled) return;
        setValues({
          name: details.name,
          code: details.code,
          provinceId: details.provinceId,
          status: details.status,
        });
      })
      .catch(() => !cancelled && setLoadError(true));
    return () => {
      cancelled = true;
    };
  }, [isOpen, isCreate, locationId]);

  const handleFieldChange = useCallback(
    (name: string, value: string) => {
      const next = { ...values, [name]: value };
      setValues(next);
      setErrors(prev => {
        const updated = { ...prev };
        const fieldErrors = validateSchema(schema, next, optionsMap);
        if (fieldErrors[name]) updated[name] = fieldErrors[name];
        else delete updated[name];
        return updated;
      });
    },
    [values, schema, optionsMap],
  );

  const handleSubmit = useCallback(async () => {
    if (loadError) return;
    const validationErrors = validateSchema(schema, values, optionsMap);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }
    setIsSubmitting(true);
    try {
      await onSave({
        name: values.name.trim(),
        code: values.code.trim(),
        provinceId: values.provinceId,
        status: values.status as LocationStatus,
      });
    } catch (error: any) {
      // Other errors are alerted by the screen; a duplicate code belongs under the code field
      if (error?.code === 'DUPLICATE_CODE') setErrors({ code: error.message });
    } finally {
      setIsSubmitting(false);
    }
  }, [loadError, schema, values, optionsMap, onSave]);

  const title = isSite
    ? t(
        isCreate ? 'admin.locations.addSiteTitle' : isView ? 'admin.locations.viewSiteTitle' : 'admin.locations.editSiteTitle',
        isCreate ? 'Add New Site' : isView ? 'Site Details' : 'Edit Site',
      )
    : t(
        isCreate
          ? 'admin.locations.addProvinceTitle'
          : isView
          ? 'admin.locations.viewProvinceTitle'
          : 'admin.locations.editProvinceTitle',
        isCreate ? 'Add New Province' : isView ? 'Province Details' : 'Edit Province',
      );
  const saveText = isCreate
    ? t(isSite ? 'admin.locations.saveSite' : 'admin.locations.saveProvince', isSite ? 'Save Site' : 'Save Province')
    : t('admin.locations.saveChanges', 'Save Changes');

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      headerTitle={title}
      showCloseButton={true}
      closeOnOverlayClick={!isSubmitting}
      style={{ zIndex: 9999 }}
    >
      <VStack space="md" width="100%" px="$1">
        {loadError ? (
          <Text fontSize="$sm" color="$error600">
            {t('admin.locations.loadDetailsError', 'Could not load the details. Please close and try again.')}
          </Text>
        ) : (
          <SchemaFormRenderer
            schema={schema}
            values={values}
            errors={errors}
            onFieldChange={handleFieldChange}
            optionsMap={optionsMap}
            disabled={isSubmitting}
            mode={isView ? 'preview' : undefined}
            t={formT}
            _input={INPUT_STYLE}
            firstNameRef={firstFieldRef}
          />
        )}
        <FormActions
          cancelText={isView ? t('common.close', 'Close') : t('common.cancel', 'Cancel')}
          confirmText={isView ? undefined : saveText}
          isSubmitting={isSubmitting}
          onCancel={onClose}
          onConfirm={handleSubmit}
        />
      </VStack>
    </Modal>
  );
};

export default LocationFormModal;
