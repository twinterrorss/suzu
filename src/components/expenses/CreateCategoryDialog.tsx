import { useDemoMode } from '@/contexts/demo';
import { useQueryClient } from '@tanstack/react-query';
import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  initialName?: string;
}

const EMOJI_OPTIONS = [
  '🏢', '⚡', '👥', '📝', '📈', '🚗', '💻', '🔧',
  '🍽️', '📱', '🏥', '🎓', '🏦', '✈️', '🛒', '🎯',
  '💡', '📊', '🔒', '🎨', '📺', '☕', '📚', '🚀'
];

const COLOR_OPTIONS = [
  '#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EF4444', '#06B6D4',
  '#6B7280', '#DC2626', '#059669', '#7C3AED', '#EA580C', '#0891B2'
];

const CreateCategoryDialog: React.FC<Props> = ({ open, onClose, onCreated, initialName = "" }) => {
  const { isDemo } = useDemoMode();
  const queryClient = useQueryClient();
  useEffect(() => { if(open) setName(initialName); }, [open,initialName]);
  const [name, setName] = useState(initialName);
  const [selectedIcon, setSelectedIcon] = useState('📝');
  const [selectedColor, setSelectedColor] = useState('#3B82F6');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || loading) return;
    if(isDemo){toast.info('В демо-режиме изменения не сохраняются');return;}

    setLoading(true);
    
    try {
      const user = await supabase.auth.getUser();
      if (!user.data.user) {
        toast.error('Необходимо войти в систему');
        setLoading(false);
        return;
      }

      const { error } = await supabase
        .from('expense_categories')
        .insert([{
          name: name.trim(),
          icon: selectedIcon,
          color: selectedColor,
          user_id: user.data.user.id
        }]);

      if (error) {
        toast.error('Ошибка при создании категории');
        console.error('Error creating category:', error);
      } else {
        toast.success('Категория успешно создана');
        setName("");
        setSelectedIcon('📝');
        setSelectedColor('#3B82F6');
        await queryClient.invalidateQueries({queryKey:['categories']});
        onCreated();
        onClose();
      }
    } catch (error) {
      toast.error('Ошибка при создании категории');
      console.error('Error creating category:', error);
    }
    
    setLoading(false);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Создать категорию</DialogTitle>
          <DialogDescription>
            Добавьте новую категорию для классификации расходов
          </DialogDescription>
        </DialogHeader>
        
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="name">Название категории</Label>
            <Input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Введите название категории"
              required
            />
          </div>

          <div>
            <Label>Выберите иконку</Label>
            <div className="grid grid-cols-8 gap-2 mt-2">
              {EMOJI_OPTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => setSelectedIcon(emoji)}
                  className={`p-2 rounded border text-lg hover:bg-gray-50 ${
                    selectedIcon === emoji ? 'border-blue-500 bg-blue-50' : 'border-gray-200'
                  }`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          <div>
            <Label>Выберите цвет</Label>
            <div className="grid grid-cols-6 gap-2 mt-2">
              {COLOR_OPTIONS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setSelectedColor(color)}
                  className={`w-8 h-8 rounded border-2 ${
                    selectedColor === color ? 'border-gray-600' : 'border-gray-200'
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          </div>

          <div className="flex gap-2 justify-end pt-4">
            <Button variant="outline" type="button" onClick={onClose} disabled={loading}>
              Отмена
            </Button>
            <Button type="submit" disabled={loading || !name.trim()}>
              {loading ? 'Создание...' : 'Создать'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default CreateCategoryDialog;
