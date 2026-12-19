import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function HeroSection() {
  return <section className="gradient-primary px-6 pb-20 pt-36 text-white sm:pb-28 sm:pt-44">
    <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[1.15fr_1fr]">
      <div className="text-center lg:text-left">
        <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/30 px-4 py-2"><BookOpen className="h-4 w-4" /> Бесплатно для пользователей</p>
        <h1 className="text-4xl font-bold leading-tight sm:text-6xl">Бесплатная бухгалтерская программа</h1>
        <p className="mt-4 text-xl font-medium text-white/90 sm:text-2xl">для ИП и ТОО в Казахстане</p>
        <p className="mx-auto mb-8 mt-6 max-w-2xl text-lg leading-relaxed text-white/90 sm:text-xl lg:mx-0">Онлайн-бухгалтерия в браузере: продажи и расходы, счета, клиенты, зарплата, налог по вашему режиму и черновики деклараций. Без подписки и установки.</p>
        <div className="flex flex-col items-stretch justify-center gap-4 sm:flex-row lg:justify-start">
          <Button asChild size="lg" className="bg-white text-primary hover:bg-white/90"><Link to="/signup">Начать бесплатно <ArrowRight className="ml-2 h-4 w-4" /></Link></Button>
          <Button asChild size="lg" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white"><Link to="/dashboard?demo=1">Посмотреть демо</Link></Button>
        </div>
        <p className="mt-6 text-sm text-white/80">Демо открывается без регистрации. Банковская карта не нужна.</p>
      </div>
      <figure className="mx-auto w-full max-w-sm lg:max-w-md">
        <img src="/landing-astronaut.webp" width={720} height={894} alt="Космонавт в скафандре разбирает счета и чеки за рабочим столом с калькулятором" className="aspect-[928/1152] w-full rounded-3xl border-4 border-white/80 object-cover shadow-2xl shadow-black/30" />
      </figure>
    </div>
  </section>;
}
