
import React from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface TransactionDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transaction: { description?: string } | null;
  onDelete: () => void;
}

const TransactionDeleteDialog: React.FC<TransactionDeleteDialogProps> = ({
  open,
  onOpenChange,
  transaction,
  onDelete,
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Удалить операцию</DialogTitle>
      </DialogHeader>
      <div className="py-4">
        Вы уверены, что хотите удалить операцию{" "}
        <span className="font-bold">{transaction?.description}</span>?
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Отмена
        </Button>
        <Button variant="destructive" onClick={onDelete}>
          Удалить
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

export default TransactionDeleteDialog;

