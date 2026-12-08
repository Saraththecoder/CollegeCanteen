export interface DefaultMenuItemData {
  id: string;
  name: string;
  description: string;
  price: number;
  category: 'breakfast' | 'lunch' | 'snacks' | 'beverages';
  preparationTime: number;
  isAvailable: boolean;
  isVegetarian: boolean;
  isSpicy: boolean;
  imageUrl: string;
  stockCount: number;
}

export const AITS_DEFAULT_MENU_DATA: DefaultMenuItemData[] = [
  {
    id: 'aits_dosa',
    name: 'Masala Dosa',
    description: 'Crisp fermented crepe filled with spiced potato masala, served with coconut chutney & sambar.',
    price: 45,
    category: 'breakfast',
    preparationTime: 8,
    isAvailable: true,
    isVegetarian: true,
    isSpicy: false,
    imageUrl: 'https://images.unsplash.com/photo-1589301760014-d929f3979dbc?auto=format&fit=crop&w=800&q=80',
    stockCount: 100
  },
  {
    id: 'aits_idli',
    name: 'Idli Sambar (2 Pcs)',
    description: 'Steamed fluffy rice cakes served with hot vegetable sambar and fresh ground coconut chutney.',
    price: 30,
    category: 'breakfast',
    preparationTime: 5,
    isAvailable: true,
    isVegetarian: true,
    isSpicy: false,
    imageUrl: 'https://images.unsplash.com/photo-1589301760014-d929f3979dbc?auto=format&fit=crop&w=800&q=80',
    stockCount: 150
  },
  {
    id: 'aits_vada',
    name: 'Medu Vada (2 Pcs)',
    description: 'Golden-fried crispy lentil doughnuts with cumin, peppercorns, and curry leaves.',
    price: 35,
    category: 'breakfast',
    preparationTime: 6,
    isAvailable: true,
    isVegetarian: true,
    isSpicy: false,
    imageUrl: 'https://images.unsplash.com/photo-1626777552726-4a6b54c97e46?auto=format&fit=crop&w=800&q=80',
    stockCount: 80
  },
  {
    id: 'aits_chk_biryani',
    name: 'Chicken Dum Biryani',
    description: 'Fragrant Basmati rice cooked with marinated chicken, aromatic spices, served with raita and mirchi ka salan.',
    price: 120,
    category: 'lunch',
    preparationTime: 12,
    isAvailable: true,
    isVegetarian: false,
    isSpicy: true,
    imageUrl: 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=800&q=80',
    stockCount: 60
  },
  {
    id: 'aits_egg_biryani',
    name: 'Egg Biryani',
    description: 'Spiced aromatic rice tossed with two hard-boiled roasted eggs, caramelized onions and herbs.',
    price: 90,
    category: 'lunch',
    preparationTime: 10,
    isAvailable: true,
    isVegetarian: false,
    isSpicy: true,
    imageUrl: 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=800&q=80',
    stockCount: 50
  },
  {
    id: 'aits_fried_rice',
    name: 'Veg Fried Rice',
    description: 'Wok-tossed Indo-Chinese rice with crunchy carrots, beans, bell peppers, and scallions.',
    price: 60,
    category: 'lunch',
    preparationTime: 10,
    isAvailable: true,
    isVegetarian: true,
    isSpicy: true,
    imageUrl: 'https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=800&q=80',
    stockCount: 70
  },
  {
    id: 'aits_veg_meals',
    name: 'South Indian Veg Meals',
    description: 'Steamed rice, sambar, rasam, curd, poriyal, papad, and pickle on traditional platter.',
    price: 70,
    category: 'lunch',
    preparationTime: 5,
    isAvailable: true,
    isVegetarian: true,
    isSpicy: false,
    imageUrl: 'https://images.unsplash.com/photo-1610057099443-fde8c4d50f91?auto=format&fit=crop&w=800&q=80',
    stockCount: 90
  },
  {
    id: 'aits_samosa',
    name: 'Samosa with Chutney (2 Pcs)',
    description: 'Crispy pyramid pastry stuffed with spiced potatoes and peas, served with mint and tamarind chutney.',
    price: 25,
    category: 'snacks',
    preparationTime: 5,
    isAvailable: true,
    isVegetarian: true,
    isSpicy: true,
    imageUrl: 'https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=800&q=80',
    stockCount: 120
  },
  {
    id: 'aits_coffee',
    name: 'South Indian Filter Coffee',
    description: 'Traditional chicory-infused decoction with frothed whole milk, served piping hot.',
    price: 15,
    category: 'beverages',
    preparationTime: 4,
    isAvailable: true,
    isVegetarian: true,
    isSpicy: false,
    imageUrl: 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=800&q=80',
    stockCount: 200
  },
  {
    id: 'aits_chai',
    name: 'Masala Chai',
    description: 'Brewed Assam tea leaves infused with crushed ginger, cardamom, and cloves with warm milk.',
    price: 12,
    category: 'beverages',
    preparationTime: 4,
    isAvailable: true,
    isVegetarian: true,
    isSpicy: false,
    imageUrl: 'https://images.unsplash.com/photo-1576092768241-dec231879fc3?auto=format&fit=crop&w=800&q=80',
    stockCount: 250
  },
  {
    id: 'aits_lime_soda',
    name: 'Fresh Lime Soda',
    description: 'Chilled bubbly soda with freshly squeezed green lime, mint, and black salt.',
    price: 20,
    category: 'beverages',
    preparationTime: 3,
    isAvailable: true,
    isVegetarian: true,
    isSpicy: false,
    imageUrl: 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=800&q=80',
    stockCount: 100
  }
];
