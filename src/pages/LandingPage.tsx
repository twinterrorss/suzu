import { Link } from 'react-router-dom';
import Logo from '@/components/layout/Logo';
import HeroSection from '@/components/landing/HeroSection';
import FeaturesSection from '@/components/landing/FeaturesSection';
import WhyFreeSection from '@/components/landing/WhyFreeSection';
import FAQSection from '@/components/landing/FAQSection';

export default function LandingPage() {
  return <div className="min-h-screen bg-background">
    <header className="absolute inset-x-0 top-0 z-10 border-b border-white/20 text-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5">
        <Link to="/" className="flex items-center gap-2 text-lg font-semibold sm:text-2xl"><Logo className="sm:h-9 sm:w-9" />Suzu</Link>
        <nav className="flex items-center gap-2 sm:gap-4"><Link to="/help" className="px-2 py-2 hover:underline">Помощь</Link><Link to="/signin" className="rounded-xl border border-white/40 px-5 py-2 hover:bg-white/10">Войти</Link></nav>
      </div>
    </header>
    <main><HeroSection /><FeaturesSection /><WhyFreeSection /><FAQSection /></main>
    <footer className="bg-foreground px-6 py-10 text-center text-background">
      <p className="flex items-center justify-center gap-2 text-xl font-semibold"><Logo />Suzu</p>
      <p className="mt-2">Бесплатное бухгалтерское приложение</p>
      <div className="my-6 flex flex-wrap justify-center gap-6"><Link to="/signup" className="underline">Создать аккаунт</Link><Link to="/dashboard?demo=1" className="underline">Посмотреть демо</Link><Link to="/help" className="underline">Центр помощи</Link><Link to="/privacy" className="underline">Аналитика</Link></div>
      <p className="text-sm opacity-75">© {new Date().getFullYear()} Suzu</p>
    </footer>
  </div>;
}
