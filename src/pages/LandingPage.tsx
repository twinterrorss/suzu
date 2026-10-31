import { Link } from 'react-router-dom';
import HeroSection from '@/components/landing/HeroSection';
import FeaturesSection from '@/components/landing/FeaturesSection';
import WhyFreeSection from '@/components/landing/WhyFreeSection';
import FAQSection from '@/components/landing/FAQSection';

export default function LandingPage() {
  return <div className="min-h-screen bg-background">
    <header className="absolute inset-x-0 top-0 z-10 border-b border-white/20 text-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5">
        <Link to="/" className="text-lg font-semibold sm:text-2xl">Accounting app</Link>
        <Link to="/signin" className="rounded-xl border border-white/40 px-5 py-2 hover:bg-white/10">Войти</Link>
      </div>
    </header>
    <main><HeroSection /><FeaturesSection /><WhyFreeSection /><FAQSection /></main>
    <footer className="bg-foreground px-6 py-10 text-center text-background">
      <p className="text-xl font-semibold">Accounting app</p>
      <p className="mt-2">Бесплатное приложение для учёта бизнеса</p>
      <div className="my-6 flex flex-wrap justify-center gap-6"><Link to="/signup" className="underline">Создать аккаунт</Link><Link to="/dashboard?demo=1" className="underline">Посмотреть демо</Link></div>
      <p className="text-sm opacity-75">© {new Date().getFullYear()} Accounting app</p>
    </footer>
  </div>;
}
