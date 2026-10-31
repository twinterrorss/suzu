
import React, { useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useCategories, ExpenseCategory } from "./useCategories";
import { Plus, Search } from "lucide-react";
import { Label } from "@/components/ui/label";

interface Props {
  value?: string;
  onChange: (category: string) => void;
}

const EMOJIS = [
  "🏢", "⚡", "👥", "📝", "📈", "🚗", "💻", "🔧",
  "🍽️", "📱", "🏥", "🎓", "🏦", "✈️", "🛒", "🎯",
  "💡", "📊", "🔒", "🎨", "📺", "☕", "📚", "🚀"
];

const COLORS = [
  "#3B82F6", "#10B981", "#F59E0B", "#8B5CF6", "#EF4444", "#06B6D4",
  "#6B7280", "#DC2626", "#059669", "#7C3AED", "#EA580C", "#0891B2"
];

const CategorySelector: React.FC<Props> = ({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  const [inputValue, setInputValue] = useState(value || "");
  const [createMode, setCreateMode] = useState(false);
  const [newEmoji, setNewEmoji] = useState<string>("📝");
  const [newColor, setNewColor] = useState<string>(COLORS[0]);
  const inputRef = useRef<HTMLInputElement>(null);

  const {
    categories,
    createCategory,
    fetchCategories,
    loading,
  } = useCategories();

  const filtered = inputValue
    ? categories.filter(
        (cat) =>
          cat.name.toLowerCase().includes(inputValue.toLowerCase())
      )
    : categories;

  const exactMatch = categories.some(
    (cat) => cat.name.toLowerCase() === inputValue.trim().toLowerCase()
  );

  const handleSelect = (cat: ExpenseCategory) => {
    setInputValue(cat.name);
    onChange(cat.name);
    setOpen(false);
    setCreateMode(false);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInputValue(e.target.value);
    if (onChange) onChange(e.target.value);
  };

  const handleNewCategory = async () => {
    if (!inputValue.trim()) return;
    
    const newCat = await createCategory({
      name: inputValue.trim(),
      icon: newEmoji,
      color: newColor,
    });
    
    if (newCat) {
      setInputValue(newCat.name);
      onChange(newCat.name);
      setOpen(false);
      setCreateMode(false);
      fetchCategories();
    }
  };

  return (
    <div className="space-y-2">
      <Label>Категория</Label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className="w-full justify-start h-auto p-3"
            onClick={() => {
              setOpen(true);
              setTimeout(() => inputRef.current?.focus(), 150);
            }}
          >
            {value ? (
              <div className="flex items-center gap-2">
                {categories.find((cat) => cat.name === value)?.icon && (
                  <span className="text-lg">
                    {categories.find((cat) => cat.name === value)?.icon}
                  </span>
                )}
                <span>{value}</span>
              </div>
            ) : (
              <span className="text-gray-500">Выберите или создайте категорию</span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-0 bg-white z-50" align="start">
          <div className="p-3 border-b bg-white">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <Input
                ref={inputRef}
                autoFocus
                value={inputValue}
                onChange={handleInputChange}
                placeholder="Начните вводить для поиска..."
                className="pl-9"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && inputValue && !exactMatch) {
                    setCreateMode(true);
                  }
                }}
              />
            </div>
          </div>
          {!createMode && (
            <div className="max-h-64 overflow-y-auto">
              {filtered.length > 0 &&
                filtered.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleSelect(cat)}
                    className="flex items-center gap-2 p-2 pl-4 rounded hover:bg-gray-50 text-left w-full"
                  >
                    <span className="text-lg">{cat.icon}</span>
                    <span className="text-sm truncate">{cat.name}</span>
                  </button>
                ))}
              {filtered.length === 0 && (
                <div className="p-4 text-center text-gray-500 text-sm">
                  Категории не найдены
                </div>
              )}
              {!exactMatch && inputValue.trim() && (
                <div className="mt-2 px-4 pb-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full flex items-center gap-2 text-blue-600 hover:text-blue-700"
                    type="button"
                    onClick={() => setCreateMode(true)}
                  >
                    <Plus className="h-4 w-4" />
                    Создать новую категорию "{inputValue.trim()}"
                  </Button>
                </div>
              )}
            </div>
          )}
          {createMode && (
            <div className="p-4 space-y-3">
              <div className="text-sm font-medium">Создание новой категории: "{inputValue.trim()}"</div>
              
              <div>
                <div className="mb-2 text-xs text-gray-500">Иконка (необязательно)</div>
                <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                  {EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => setNewEmoji(emoji)}
                      className={`rounded p-1 text-lg hover:bg-gray-100 ${emoji === newEmoji ? "ring-2 ring-blue-400 bg-blue-50" : ""}`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
              
              <div>
                <div className="mb-2 text-xs text-gray-500">Цвет (необязательно)</div>
                <div className="flex flex-wrap gap-2">
                  {COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setNewColor(color)}
                      className="w-6 h-6 rounded-full border-2"
                      style={{
                        background: color,
                        borderColor: newColor === color ? "#000" : "#e5e7eb",
                      }}
                    />
                  ))}
                </div>
              </div>
              
              <div className="flex gap-2 justify-end pt-2">
                <Button
                  variant="outline"
                  type="button"
                  size="sm"
                  onClick={() => setCreateMode(false)}
                >
                  Отмена
                </Button>
                <Button
                  onClick={handleNewCategory}
                  size="sm"
                  disabled={loading || !inputValue.trim()}
                >
                  {loading ? "Создание..." : "Создать"}
                </Button>
              </div>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
};

export default CategorySelector;
