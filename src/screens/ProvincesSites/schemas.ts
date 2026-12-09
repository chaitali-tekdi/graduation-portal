import { FormSection } from '@components/SchemaFormRenderer/type';

/**
 * Province / Site form schemas, rendered by SchemaFormRenderer exactly like the Create User form
 * (same field styling, inline errors and rule format). Code and parent province are locked on edit.
 */
const CONTAINER_STYLE = { borderWidth: 0, p: 0, m: 0 } as const;

const nameField = (label: string, placeholder: string) => ({
  name: 'name',
  type: 'text' as const,
  autoFocus: true,
  required: true,
  label: { key: 'name', fallback: label },
  placeholder: { key: 'namePlaceholder', fallback: placeholder },
  validation: [
    { rule: 'required' as const, message: { key: 'errors.nameRequired', fallback: 'Name is required' } },
    { rule: 'maxLength' as const, value: 200, message: { key: 'errors.nameMax', fallback: 'Name is too long' } },
  ],
});

// Mirrors the backend add validator: code is required and must not contain spaces
const codeField = (label: string, placeholder: string, locked: boolean) => ({
  name: 'code',
  type: 'text' as const,
  required: true,
  disabled: locked,
  label: { key: 'code', fallback: label },
  placeholder: { key: 'codePlaceholder', fallback: placeholder },
  validation: [
    { rule: 'required' as const, message: { key: 'errors.codeRequired', fallback: 'Code is required' } },
    {
      rule: 'pattern' as const,
      value: '^\\S+$',
      message: { key: 'errors.codeNoSpaces', fallback: 'Code must not contain spaces' },
    },
    { rule: 'maxLength' as const, value: 50, message: { key: 'errors.codeMax', fallback: 'Code is too long' } },
  ],
});

export const getProvinceSchema = (isCreate: boolean): FormSection[] => [
  {
    type: 'section',
    id: 'province',
    _container: CONTAINER_STYLE,
    rows: [
      { fields: [nameField('Province Name', 'Enter province name')] },
      { fields: [codeField('Province Code', 'Enter province code', !isCreate)] },
    ],
  } as FormSection,
];

export const getSiteSchema = (isCreate: boolean): FormSection[] => [
  {
    type: 'section',
    id: 'site',
    _container: CONTAINER_STYLE,
    rows: [
      {
        fields: [
          {
            name: 'provinceId',
            type: 'select',
            required: true,
            disabled: !isCreate,
            label: { key: 'province', fallback: 'Province' },
            placeholder: { key: 'provincePlaceholder', fallback: 'Select province' },
            optionsSource: 'provinces',
            validation: [
              { rule: 'required', message: { key: 'errors.provinceRequired', fallback: 'Province is required' } },
            ],
          },
        ],
      },
      { fields: [nameField('Site Name', 'Enter site name')] },
      { fields: [codeField('Site Code', 'Enter site code', !isCreate)] },
      {
        fields: [
          {
            name: 'status',
            type: 'select',
            label: { key: 'status', fallback: 'Status' },
            optionsSource: 'status',
          },
        ],
      },
    ],
  } as FormSection,
];
