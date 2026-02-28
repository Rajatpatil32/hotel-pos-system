import { createContext, useContext, useState } from 'react';

const T = {
  en: {
    // Nav
    dashboard:'Dashboard', orders:'Orders', menu:'Menu', rooms:'Rooms',
    reports:'Reports', staff:'Staff', signOut:'Sign Out',
    // Common
    save:'Save Changes', cancel:'Cancel', add:'Add', edit:'Edit', delete:'Delete',
    loading:'Loading…', noData:'No data found', confirm:'Confirm',
    // Dashboard
    todayOrders:"Today's Orders", completed:'Completed', active:'Active',
    revenueCollected:'Revenue Collected', grossSales:'Gross Sales', gstCollected:'GST Collected',
    newOrders:'New Incoming Orders', roomDues:'Room Pending Dues', lowStock:'Low Stock Items',
    noNewOrders:'No new orders', noDues:'No pending dues', allStockOk:'All stock healthy',
    // Orders
    placeOrder:'Place Order', orderType:'Order Type', table:'Table', room:'Room',
    dineIn:'Dine-In', roomService:'Room Service', takeaway:'Takeaway',
    addItems:'Add Items', cart:'Cart', total:'Total', pay:'Pay',
    // Menu
    category:'Category', price:'Price', stock:'Stock', available:'Available',
    outOfStock:'Out of Stock', addItem:'Add Item', addCategory:'Add Category',
    // Rooms
    checkIn:'Check In', checkOut:'Check Out', ledger:'Ledger', settle:'Settle',
    occupied:'Occupied', vacant:'Vacant', maintenance:'Maintenance',
    guestName:'Guest Name', guestPhone:'Guest Phone',
    // Reports
    dailySales:'Daily Sales', itemWise:'Item-wise', gst:'GST Summary',
    payments:'Payments', inventory:'Inventory', roomDuesReport:'Room Dues',
    exportCSV:'Export CSV',
    // Notifications
    staleOrdersTitle:'Pending Orders from Previous Days',
    staleOrdersMsg:'orders from yesterday or earlier are still open. Review and close them.',
    markCompleted:'Mark Completed',
    reviewOrders:'Review',
    // Plan expiry
    planExpiredTitle:'Plan Expired',
    planExpiredMsg:'Your subscription has expired. Please contact your administrator to renew your plan.',
    contactAdmin:'Contact Administrator',
    // Errors
    errorGeneric:'Something went wrong. Please try again.',
  },
  hi: {
    // Nav
    dashboard:'डैशबोर्ड', orders:'ऑर्डर', menu:'मेनू', rooms:'कमरे',
    reports:'रिपोर्ट', staff:'स्टाफ', signOut:'साइन आउट',
    // Common
    save:'बदलाव सहेजें', cancel:'रद्द करें', add:'जोड़ें', edit:'संपादित करें', delete:'हटाएं',
    loading:'लोड हो रहा है…', noData:'कोई डेटा नहीं मिला', confirm:'पुष्टि करें',
    // Dashboard
    todayOrders:'आज के ऑर्डर', completed:'पूर्ण', active:'सक्रिय',
    revenueCollected:'प्राप्त राजस्व', grossSales:'कुल बिक्री', gstCollected:'GST वसूली',
    newOrders:'नए आने वाले ऑर्डर', roomDues:'कमरे के बकाया', lowStock:'कम स्टॉक आइटम',
    noNewOrders:'कोई नया ऑर्डर नहीं', noDues:'कोई बकाया नहीं', allStockOk:'सभी स्टॉक ठीक है',
    // Orders
    placeOrder:'ऑर्डर दें', orderType:'ऑर्डर प्रकार', table:'टेबल', room:'कमरा',
    dineIn:'डाइन-इन', roomService:'रूम सर्विस', takeaway:'टेकअवे',
    addItems:'आइटम जोड़ें', cart:'कार्ट', total:'कुल', pay:'भुगतान करें',
    // Menu
    category:'श्रेणी', price:'मूल्य', stock:'स्टॉक', available:'उपलब्ध',
    outOfStock:'स्टॉक समाप्त', addItem:'आइटम जोड़ें', addCategory:'श्रेणी जोड़ें',
    // Rooms
    checkIn:'चेक इन', checkOut:'चेक आउट', ledger:'लेजर', settle:'सेटल',
    occupied:'व्यस्त', vacant:'खाली', maintenance:'रखरखाव',
    guestName:'अतिथि का नाम', guestPhone:'अतिथि का फोन',
    // Reports
    dailySales:'दैनिक बिक्री', itemWise:'आइटम-वार', gst:'GST सारांश',
    payments:'भुगतान', inventory:'इन्वेंटरी', roomDuesReport:'कमरे के बकाया',
    exportCSV:'CSV निर्यात',
    // Notifications
    staleOrdersTitle:'पिछले दिनों के लंबित ऑर्डर',
    staleOrdersMsg:'कल या उससे पहले के ऑर्डर अभी भी खुले हैं। उन्हें समीक्षा करें।',
    markCompleted:'पूर्ण के रूप में चिह्नित करें',
    reviewOrders:'समीक्षा करें',
    // Plan expiry
    planExpiredTitle:'प्लान समाप्त हो गया',
    planExpiredMsg:'आपकी सदस्यता समाप्त हो गई है। कृपया अपने व्यवस्थापक से संपर्क करें।',
    contactAdmin:'व्यवस्थापक से संपर्क करें',
    // Errors
    errorGeneric:'कुछ गलत हुआ। कृपया पुनः प्रयास करें।',
  },
};

const LangContext = createContext(null);

export function LangProvider({ children }) {
  const [lang, setLang] = useState(() => {
    // Persist language preference
    return localStorage.getItem('hpos_lang') || 'en';
  });

  function switchLang(newLang) {
    const l = newLang || (lang === 'en' ? 'hi' : 'en');
    setLang(l);
    localStorage.setItem('hpos_lang', l);
  }

  function t(key) {
    return T[lang]?.[key] || T['en']?.[key] || key;
  }

  return (
    <LangContext.Provider value={{ lang, setLang, switchLang, t, toggleLang: () => switchLang() }}>
      {children}
    </LangContext.Provider>
  );
}

export function useLang() {
  const ctx = useContext(LangContext);
  if (!ctx) {
    // Fallback for components used outside provider
    return {
      lang: 'en',
      setLang: () => {},
      switchLang: () => {},
      toggleLang: () => {},
      t: (key) => T['en']?.[key] || key,
    };
  }
  return ctx;
}