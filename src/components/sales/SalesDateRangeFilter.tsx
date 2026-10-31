
import React from 'react';
import { Button } from '@/components/ui/button';
import { Calendar as CalendarIcon } from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { format } from 'date-fns';

interface Props {
  dateRange: { from: Date | undefined; to: Date | undefined };
  setDateRange: (range: { from: Date | undefined; to: Date | undefined }) => void;
  isCalendarOpen: boolean;
  setIsCalendarOpen: (open: boolean) => void;
}

const SalesDateRangeFilter: React.FC<Props> = ({
  dateRange,
  setDateRange,
  isCalendarOpen,
  setIsCalendarOpen
}) => {
  let dateRangeLabel = "Все";
  if (dateRange.from && dateRange.to) {
    dateRangeLabel =
      format(dateRange.from, "d MMM yyyy") +
      " – " +
      format(dateRange.to, "d MMM yyyy");
  } else if (dateRange.from) {
    dateRangeLabel = "С " + format(dateRange.from, "d MMM yyyy");
  } else if (dateRange.to) {
    dateRangeLabel = "До " + format(dateRange.to, "d MMM yyyy");
  }

  const handleRangeSelect = (range: { from?: Date; to?: Date } | undefined) => {
    setDateRange({ from: range?.from, to: range?.to });

    if (range?.from && range?.to && range.from !== range.to) {
      setIsCalendarOpen(false);
    }
  };

  return (
    <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-4 mb-2">
      <div className="flex items-center">
        <span className="mr-2 text-sm text-gray-600 font-medium">Период:</span>
        <Popover open={isCalendarOpen} onOpenChange={setIsCalendarOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" className="flex items-center gap-2">
              <CalendarIcon className="h-4 w-4" />
              <span className="text-sm">{dateRangeLabel}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-0">
            <Calendar
              initialFocus
              mode="range"
              selected={dateRange}
              onSelect={handleRangeSelect}
              className="p-3 pointer-events-auto"
              numberOfMonths={2}
            />
          </PopoverContent>
        </Popover>
        {(dateRange.from || dateRange.to) && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-2 text-xs underline"
            onClick={() => setDateRange({ from: undefined, to: undefined })}
          >
            Все
          </Button>
        )}
      </div>
    </div>
  );
};

export default SalesDateRangeFilter;
