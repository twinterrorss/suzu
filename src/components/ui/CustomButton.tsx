
import React from 'react';
import { Button, ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Loader2 } from 'lucide-react';

interface CustomButtonProps extends ButtonProps {
  isLoading?: boolean;
  icon?: React.ReactNode;
  className?: string;
}

const CustomButton = React.forwardRef<HTMLButtonElement, CustomButtonProps>(
  ({ children, isLoading, icon, className, ...props }, ref) => {
    return (
      <Button
        ref={ref}
        className={cn(
          "relative overflow-hidden transition-all duration-300 flex items-center justify-center gap-1.5",
          isLoading && "cursor-not-allowed",
          className
        )}
        disabled={isLoading || props.disabled}
        {...props}
      >
        {isLoading && (
          <Loader2 className="h-4 w-4 animate-spin" />
        )}
        
        {!isLoading && icon && (
          <span className="shrink-0">{icon}</span>
        )}
        
        <span className={cn(isLoading && "opacity-80")}>
          {children}
        </span>
      </Button>
    );
  }
);

CustomButton.displayName = 'CustomButton';

export default CustomButton;
