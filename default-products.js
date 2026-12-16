(function (root, createProducts) {
    const products = createProducts();
    if (typeof module !== 'undefined' && module.exports) module.exports = products;
    if (root) root.BURGER_DEFAULT_PRODUCTS = products;
}(typeof globalThis === 'undefined' ? this : globalThis, function () {
    return [
        { id: 'burger-double', category: 'burgers', name: 'Лаззат Дубли', price: 38, image: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=700&q=80', description: 'Ду котлети гӯшти гов бо Чеддар', tag: 'Бестселлер' },
        { id: 'burger-royal', category: 'burgers', name: 'Бургери Шоҳона', price: 45, image: 'https://images.unsplash.com/photo-1586190848861-99aa4a171e90?auto=format&fit=crop&w=700&q=80', description: 'Котлети калон, бекон ва соуси махсус', tag: 'Нав' },
        { id: 'pizza', category: 'pizza', name: 'Питтса Пепперони', price: 55, image: 'https://images.unsplash.com/photo-1628840042765-356cda07504e?auto=format&fit=crop&w=700&q=80', description: 'Пепперони ва панири Моцарелла', tag: '' },
        { id: 'fries', category: 'snacks', name: 'Картошка Фри', price: 15, image: 'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?auto=format&fit=crop&w=700&q=80', description: 'Тиллоӣ, гарм ва хрусткунанда', tag: '' },
        { id: 'wings', category: 'snacks', name: 'Болҳои тез', price: 28, image: 'https://images.unsplash.com/photo-1527477396000-e27163b481c2?auto=format&fit=crop&w=700&q=80', description: ' дона бо соуси хонагӣ', tag: 'Машҳур' },
        { id: 'cola', category: 'drinks', name: 'Кока-Кола 0.5л', price: 8, image: 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?auto=format&fit=crop&w=700&q=80', description: 'Хунук ва тароватбахш', tag: '' },
        { id: 'combo', category: 'combo', name: 'Комбо Лаззат', price: 62, image: 'https://images.unsplash.com/photo-1572802419224-296b0aeee0d9?auto=format&fit=crop&w=700&q=80', description: 'Бургер, фри ва нӯшокӣ', tag: '' },
        { id: 'nuggets', category: 'snacks', name: 'Наггетс', price: 24, image: 'https://images.unsplash.com/photo-1562967916-eb82221dfb92?auto=format&fit=crop&w=700&q=80', description: 'Гӯшти мурғи нарм дар қабати хӯришӣ', tag: '' }
    ];
}));
