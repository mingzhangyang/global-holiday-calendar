import React from 'react';
import { CalendarIcon } from 'lucide-react';
import { useTranslation } from '../hooks/useI18n';

const Logo = ({ 
  size = 'medium', 
  showText = true, 
  className = '',
  useImage = false,
  logoFormat = 'svg', // 'svg', 'png', or 'icon'
  titleAs = 'h1',
  variant = 'dark'
}) => {
  const { t } = useTranslation();
  const sizeClasses = {
    small: {
      icon: 20,
      text: 'text-sm',
      container: 'space-x-2'
    },
    medium: {
      icon: 40,
      text: 'text-base sm:text-xl xl:text-2xl',
      container: 'space-x-3'
    },
    large: {
      icon: 48,
      text: 'text-2xl md:text-3xl lg:text-4xl',
      container: 'space-x-4'
    }
  };

  const currentSize = sizeClasses[size];
  const TitleTag = titleAs;
  const isLightVariant = variant === 'light';

  const getLogoSrc = () => {
    if (logoFormat === 'svg') return '/logo.svg';
    if (logoFormat === 'png') return '/logo.png';
    return '/logo.png'; // fallback
  };

  return (
    <div className={`flex items-center ${currentSize.container} ${className}`}>
      <div className={`flex shrink-0 items-center justify-center rounded-xl ${
        isLightVariant
          ? ''
          : 'p-2 bg-white/12'
      }`}>
        {useImage ? (
          logoFormat === 'svg' ? (
            <img 
              src={getLogoSrc()}
              alt={t('app.title')}
              className={`flex-shrink-0`}
              style={{ 
                width: currentSize.icon, 
                height: currentSize.icon,
                filter: 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.12))'
              }}
            />
          ) : (
            <img 
              src={getLogoSrc()}
              alt={t('app.title')}
              className="object-contain flex-shrink-0 rounded-xl"
              style={{ 
                width: currentSize.icon, 
                height: currentSize.icon,
                filter: 'drop-shadow(0 2px 4px rgba(0, 0, 0, 0.15))'
              }}
            />
          )
        ) : (
          <CalendarIcon 
            size={currentSize.icon} 
            className="flex-shrink-0" 
            aria-hidden="true" 
          />
        )}
      </div>
      
      {showText && (
        <div className="text-left">
          <TitleTag 
            className={`${currentSize.text} font-bold tracking-tight ${isLightVariant ? 'text-slate-950 dark:text-white' : 'text-white'}`}
          >
            {t('app.title')}
          </TitleTag>
          {size === 'medium' || size === 'large' ? (
            <p 
              className={`hidden xl:block text-xs ${isLightVariant ? 'text-slate-500 dark:text-slate-400' : 'text-white/70'}`}
            >
              {t('app.subtitle')}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
};

export default React.memo(Logo);
