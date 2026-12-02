import React, {useState,useEffect} from 'react';
import {supabase} from '@/integrations/supabase/client';
import {useDemoMode} from '@/contexts/demo';
import {errorMessage} from '@/lib/errors';
import {toast} from 'sonner';
import {track, trackFailure} from '@/lib/analytics';
import PageContainer from '@/components/layout/PageContainer';
import AuditTrailViewer from '@/components/audit/AuditTrailViewer';
import CompanyRequisitesForm from '@/components/settings/CompanyRequisitesForm';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/contexts/auth';
import { Link, useSearchParams } from 'react-router-dom';

const TABS = ['profile', 'company', 'security', 'privacy', 'audit'];

const Settings = () => {
  const { user, profile, refreshProfile } = useAuth();
  const {isDemo}=useDemoMode();
  const [params]=useSearchParams();
  const initialTab=TABS.includes(params.get('tab')??'')?params.get('tab')!:'profile';
  const [fullName,setFullName]=useState('');
  const [currentPassword,setCurrentPassword]=useState('');const [newPassword,setNewPassword]=useState('');const [confirmation,setConfirmation]=useState('');const [busy,setBusy]=useState(false);
  useEffect(()=>{setFullName(profile?.full_name??'');},[profile]);
  const saveProfile=async()=>{if(busy||!user)return;if(isDemo){toast.info('В демо-режиме изменения не сохраняются');return;}setBusy(true);try{const {error}=await supabase.from('profiles').upsert({id:user.id,full_name:fullName.trim(),updated_at:new Date().toISOString()});if(error)throw error;await refreshProfile();track('profile_saved');toast.success('Профиль сохранён');}catch(error){trackFailure(error,'profile');toast.error(errorMessage(error));}finally{setBusy(false);}};
  const changePassword=async()=>{if(busy||!user?.email)return;if(isDemo){toast.info('В демо-режиме изменения не сохраняются');return;}if(!currentPassword||newPassword.length<8||newPassword!==confirmation){toast.error('Введите текущий пароль и два одинаковых новых пароля от 8 символов');return;}setBusy(true);try{const check=await supabase.auth.signInWithPassword({email:user.email,password:currentPassword});if(check.error)throw check.error;const {error}=await supabase.auth.updateUser({password:newPassword});if(error)throw error;track('password_changed',{from:'settings'});setCurrentPassword('');setNewPassword('');setConfirmation('');toast.success('Пароль изменён');}catch(error){toast.error(errorMessage(error));}finally{setBusy(false);}};

  return (
    <PageContainer>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Настройки</h1>
          <p className="text-muted-foreground mt-1">
            Управление настройками системы и безопасности
          </p>
        </div>

        <Tabs defaultValue={initialTab} className="space-y-4">
          <TabsList className="h-auto max-w-full flex-wrap justify-start">
            <TabsTrigger value="profile">Профиль</TabsTrigger>
            <TabsTrigger value="company">Компания</TabsTrigger>
            <TabsTrigger value="security">Безопасность</TabsTrigger>
            <TabsTrigger value="privacy">Конфиденциальность</TabsTrigger>
            <TabsTrigger value="audit">Аудит</TabsTrigger>
          </TabsList>

          <TabsContent value="profile">
            <Card>
              <CardHeader>
                <CardTitle>Профиль пользователя</CardTitle>
                <CardDescription>
                  Управление информацией профиля
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    value={user?.email || ''}
                    disabled
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="fullName">Полное имя</Label>
                  <Input
                    id="fullName"
                    value={fullName} onChange={e=>setFullName(e.target.value)}
                    placeholder="Введите полное имя"
                  />
                </div>
                <Button disabled={busy} onClick={saveProfile}>Сохранить изменения</Button>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="company">
            <CompanyRequisitesForm />
          </TabsContent>

          <TabsContent value="security">
            <Card>
              <CardHeader>
                <CardTitle>Безопасность</CardTitle>
                <CardDescription>
                  Управление паролем и безопасностью аккаунта
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="currentPassword">Текущий пароль</Label>
                  <Input
                    id="currentPassword" value={currentPassword} onChange={e=>setCurrentPassword(e.target.value)} autoComplete="current-password"
                    type="password"
                    placeholder="Введите текущий пароль"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="newPassword">Новый пароль</Label>
                  <Input
                    id="newPassword" value={newPassword} onChange={e=>setNewPassword(e.target.value)} autoComplete="new-password"
                    type="password"
                    placeholder="Введите новый пароль"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirmPassword">Подтвердить пароль</Label>
                  <Input
                    id="confirmPassword" value={confirmation} onChange={e=>setConfirmation(e.target.value)} autoComplete="new-password"
                    type="password"
                    placeholder="Подтвердите новый пароль"
                  />
                </div>
                <Button disabled={busy} onClick={changePassword}>Изменить пароль</Button>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="privacy">
            <Card>
              <CardHeader>
                <CardTitle>Конфиденциальность</CardTitle>
                <CardDescription>
                  Какие действия отмечаются для аналитики, что не передаётся, и как разрешить или запретить отправку в этом браузере
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild><Link to="/privacy">Открыть настройки аналитики</Link></Button>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="audit">
            <AuditTrailViewer />
          </TabsContent>
        </Tabs>
      </div>
    </PageContainer>
  );
};

export default Settings;
