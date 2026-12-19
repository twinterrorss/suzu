import PublicLayout from '@/components/landing/PublicLayout';
import HeroSection from '@/components/landing/HeroSection';
import FeaturesSection from '@/components/landing/FeaturesSection';
import Import1CSection from '@/components/landing/Import1CSection';
import WhyFreeSection from '@/components/landing/WhyFreeSection';
import FAQSection from '@/components/landing/FAQSection';
import { usePageMeta } from '@/hooks/usePageMeta';

const LANDING_META = {
  title: 'Suzu — бесплатная бухгалтерская программа онлайн для ИП и ТОО в Казахстане',
  description: 'Бесплатная онлайн-бухгалтерия для ИП и ТОО в Казахстане: продажи и расходы, счета, зарплата, налоги и декларации, ЭСФ. Перенос данных из 1С. Без подписки и банковской карты.',
  path: '/',
};

export default function LandingPage() {
  usePageMeta(LANDING_META);
  return <PublicLayout><HeroSection /><FeaturesSection /><Import1CSection /><WhyFreeSection /><FAQSection /></PublicLayout>;
}
