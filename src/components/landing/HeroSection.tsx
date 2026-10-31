import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function HeroSection() {
  return <section className="gradient-primary px-6 pb-20 pt-36 text-white sm:pb-28 sm:pt-44">
    <div className="mx-auto max-w-4xl text-center">
      <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/30 px-4 py-2"><BookOpen className="h-4 w-4" /> Бесплатно для пользователей</p>
      <h1 className="text-4xl font-bold leading-tight sm:text-6xl">Учёт бизнеса<br />в одном приложении</h1>
      <p className="mx-auto mb-8 mt-6 max-w-2xl text-lg leading-relaxed text-white/90 sm:text-xl">Ведите продажи и расходы, создавайте счета, храните сведения о клиентах и сотрудниках. Смотрите отчёты и выгружайте данные для сверки.</p>
      <div className="flex flex-col items-stretch justify-center gap-4 sm:flex-row">
        <Button asChild size="lg" className="bg-white text-primary hover:bg-white/90"><Link to="/signup">Начать бесплатно <ArrowRight className="ml-2 h-4 w-4" /></Link></Button>
        <Button asChild size="lg" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white"><Link to="/dashboard?demo=1">Посмотреть демо</Link></Button>
      </div>
      <p className="mt-6 text-sm text-white/80">Демо открывается без регистрации. Банковская карта не нужна.</p>
    </div>
  </section>;
}
