import {supabase} from '@/integrations/supabase/client';
import {useDemoMode} from '@/contexts/demo';
import {useAuth} from '@/contexts/auth';
import {toast} from 'sonner';
import {errorMessage} from '@/lib/errors';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

const LogoGenerator = () => {
  const {isDemo}=useDemoMode();
  const {user}=useAuth();
  const [logos, setLogos] = useState<string[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);

  const logoPrompts = [
    "Modern minimalist logo for 'Accounting app' accounting software, clean typography, professional blue and green colors, simple geometric shapes, white background",
    "Elegant logo design for 'Accounting app' financial platform, incorporating a subtle checkmark or calculator symbol, navy blue and teal color scheme, sophisticated font",
    "Professional SaaS logo for 'Accounting app' business automation, abstract arrow or growth symbol, gradient blue colors, modern sans-serif typeface",
    "Clean corporate logo for 'Accounting app' accounting service, circular badge design with text, trustworthy blue palette, minimalist approach",
    "Contemporary logo for 'Accounting app' finance app, stylized 'A' lettermark, premium green and blue gradient, sleek modern design"
  ];

  const generateLogos = async () => {
    if(isDemo||!user){toast.error('Войдите в аккаунт для генерации');return;}
    setIsGenerating(true);
    setLogos([]);
    
    try {
      const generatedLogos = [];
      
      for (const prompt of logoPrompts) {
        const {data,error}=await supabase.functions.invoke('generate-logo',{body:{prompt}});
        if(error)throw error;
        if(!data?.image)throw new Error(data?.error||'Сервис не вернул изображение');
        if (data.image) {
          generatedLogos.push(data.image);
        }
      }
      
      setLogos(generatedLogos);
    } catch (error) {
      toast.error('Генерация не выполнена: '+errorMessage(error));
    } finally {
      setIsGenerating(false);
    }
  };

  const downloadLogo = (logoData: string, index: number) => {
    const link = document.createElement('a');
    link.href = logoData;
    link.download = `accounting-app-logo-option-${index + 1}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="max-w-6xl mx-auto p-6">
      <div className="text-center mb-8">
        <h1 className="text-3xl font-bold mb-4">Accounting app Logo Generator</h1>
        <p className="text-gray-600 mb-6">
          Generate professional logos for your accounting platform
        </p>
        
        <Button 
          onClick={generateLogos}
          disabled={isGenerating}
          className="px-8 py-3 text-lg"
        >
          {isGenerating ? 'Generating Logos...' : 'Generate Logo Options'}
        </Button>
      </div>

      {isGenerating && (
        <div className="text-center py-8">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
          <p>Creating professional logos for Accounting app...</p>
        </div>
      )}

      {logos.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {logos.map((logo, index) => (
            <Card key={index} className="p-4">
              <div className="aspect-square bg-white rounded-lg mb-4 flex items-center justify-center border">
                <img 
                  src={logo} 
                  alt={`Accounting app Logo Option ${index + 1}`}
                  className="max-w-full max-h-full object-contain"
                />
              </div>
              <div className="text-center">
                <h3 className="font-semibold mb-2">Option {index + 1}</h3>
                <Button 
                  onClick={() => downloadLogo(logo, index)}
                  variant="outline"
                  className="w-full"
                >
                  Download Logo
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default LogoGenerator;
