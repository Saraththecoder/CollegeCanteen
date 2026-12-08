import React, { createContext, useContext, useState, useEffect } from 'react';
import { MenuItem } from '../types';

interface CartContextType {
  items: MenuItem[];
  quantities: Record<string, number>;
  orderNote: string;
  setOrderNote: (note: string) => void;
  addToCart: (item: MenuItem, openDrawer?: boolean) => void;
  removeFromCart: (itemId: string) => void;
  updateQuantity: (itemId: string, delta: number) => void;
  reorderItems: (itemsToLoad: MenuItem[], nextQuantities: Record<string, number>) => void;
  clearCart: () => void;
  totalItems: number;
  totalPrice: number;
  isCartOpen: boolean;
  toggleCart: () => void;
}

const CartContext = createContext<CartContextType>({} as CartContextType);

export const useCart = () => useContext(CartContext);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [orderNote, setOrderNoteState] = useState<string>('');
  const [isCartOpen, setIsCartOpen] = useState(false);

  // Load from local storage
  useEffect(() => {
    const savedCart = localStorage.getItem('noir_cart');
    if (savedCart) {
      try {
        const parsed = JSON.parse(savedCart);
        if (parsed && Array.isArray(parsed.items) && parsed.quantities && typeof parsed.quantities === 'object') {
          setItems(parsed.items);
          setQuantities(parsed.quantities);
          if (typeof parsed.orderNote === 'string') {
            setOrderNoteState(parsed.orderNote.slice(0, 200));
          }
        }
      } catch {
        localStorage.removeItem('noir_cart');
      }
    }
  }, []);

  // Save to local storage
  useEffect(() => {
    localStorage.setItem('noir_cart', JSON.stringify({ items, quantities, orderNote }));
  }, [items, quantities, orderNote]);

  const setOrderNote = (note: string) => {
    setOrderNoteState(note.slice(0, 200));
  };

  const getMaxAllowed = (item?: MenuItem): number => {
    if (item && typeof item.stockCount === 'number' && item.stockCount >= 0) {
      return Math.min(item.stockCount, 50);
    }
    return 50;
  };

  const addToCart = (item: MenuItem, openDrawer = false) => {
    if (!item.isAvailable) return;
    const maxQty = getMaxAllowed(item);
    const currentQty = quantities[item.id] || 0;
    if (currentQty >= maxQty) return;

    if (!currentQty) {
      setItems((prev) => [...prev, item]);
      setQuantities((prev) => ({ ...prev, [item.id]: 1 }));
    } else {
      setQuantities((prev) => ({ ...prev, [item.id]: Math.min(maxQty, currentQty + 1) }));
    }

    if (openDrawer) {
      setIsCartOpen(true);
    }
  };

  const removeFromCart = (itemId: string) => {
    setItems((prev) => prev.filter(i => i.id !== itemId));
    setQuantities((prev) => {
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  };

  const updateQuantity = (itemId: string, delta: number) => {
    const item = items.find((i) => i.id === itemId);
    const maxQty = getMaxAllowed(item);
    const current = quantities[itemId] || 0;
    const newQty = Math.min(maxQty, current + delta);
    if (newQty <= 0) {
      removeFromCart(itemId);
    } else {
      setQuantities((prev) => ({ ...prev, [itemId]: newQty }));
    }
  };

  const reorderItems = (itemsToLoad: MenuItem[], nextQuantities: Record<string, number>) => {
    setItems(itemsToLoad);
    setQuantities(nextQuantities);
    setIsCartOpen(true);
  };

  const clearCart = () => {
    setItems([]);
    setQuantities({});
    setOrderNoteState('');
  };

  const toggleCart = () => setIsCartOpen((prev) => !prev);

  const totalItems = Object.values(quantities).reduce((a: number, b: number) => a + b, 0);
  const totalPrice = items.reduce((sum, item) => sum + (item.price * (quantities[item.id] || 0)), 0);

  return (
    <CartContext.Provider value={{
      items,
      quantities,
      orderNote,
      setOrderNote,
      addToCart,
      removeFromCart,
      updateQuantity,
      reorderItems,
      clearCart,
      totalItems,
      totalPrice,
      isCartOpen,
      toggleCart,
    }}>
      {children}
    </CartContext.Provider>
  );
};