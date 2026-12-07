import React from 'react';
import { HStack, VStack, Text } from '@ui';
import { titleHeaderStyles } from './Styles';
import { useLanguage } from '@contexts/LanguageContext';
import { usePlatform } from '@utils/platform';

export interface TitleHeaderProps {
  title: string; // Translation key for the header title
  description?: string; // Optional translation key for the header description
  right?: React.ReactNode;
  bottom?: React.ReactNode;
}

const TitleHeader: React.FC<TitleHeaderProps> = ({
  title,
  description,
  right,
  bottom,
}) => {
  const { t } = useLanguage();
  const { isMobile } = usePlatform();

  return (
    <VStack width="100%" space="md">
      <HStack
        justifyContent={isMobile ? 'flex-start' : 'space-between'}
        alignItems={isMobile ? 'flex-start' : 'center'}
        flexWrap="wrap"
        width="100%"
        flexDirection={isMobile ? 'column' : 'row'}
      >
        <VStack {...titleHeaderStyles.textContainer} flex={1}>
          <Text {...titleHeaderStyles.titleText}>{t(title)}</Text>
          {description ? (
            <Text {...titleHeaderStyles.descriptionText}>{t(description)}</Text>
          ) : null}
          {bottom && <VStack marginTop={'$3'}>{bottom}</VStack>}
        </VStack>

        {/* 
          Conditionally render right-side content (action buttons, icons, etc.)
          - Only renders if 'right' prop is provided (not null/undefined)
          - On mobile: appears below title/description, buttons stack vertically
          - On desktop: appears on the right side with flex-end alignment
          - This allows screens to optionally include action buttons without breaking layout
        */}
        {right && !isMobile && (
          <VStack
            alignItems="flex-end"
          >
            {right}
          </VStack>
        )}
      </HStack>

      {/* Mobile: Render buttons below title */}
      {right && isMobile && (
        <VStack width="$full" space="sm">
          {right}
        </VStack>
      )}
    </VStack>
  );
};

export default TitleHeader;
