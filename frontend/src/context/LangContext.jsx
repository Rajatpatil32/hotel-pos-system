import { createContext, useContext, useState } from 'react';

/*
 * ═══════════════════════════════════════════════════════════
 *  MULTI-LANGUAGE SYSTEM
 *  To add a new language:
 *    1. Add a new key in LANGUAGES (e.g. 'mr' for Marathi)
 *    2. Copy the 'en' block, translate all values
 *    3. The app will automatically show it in the language picker
 * ═══════════════════════════════════════════════════════════
 */

export const LANGUAGES = {
  en: { label: 'English',  nativeLabel: 'English', flag: '🇬🇧' },
  hi: { label: 'Hindi',    nativeLabel: 'हिंदी',    flag: '🇮🇳' },
  // To add Spanish: uncomment below and fill translations
  // es: { label: 'Spanish', nativeLabel: 'Español', flag: '🇪🇸' },
};

const T = {
  // ─────────────────────────────────────────
  // ENGLISH
  // ─────────────────────────────────────────
  en: {
    // Nav
    dashboard:'Dashboard', orders:'Orders', menu:'Menu', rooms:'Rooms',
    reports:'Reports', staff:'Staff', ops:'Operations', signOut:'Sign Out',
    // Common
    save:'Save Changes', cancel:'Cancel', add:'Add', edit:'Edit', delete:'Delete',
    loading:'Loading…', noData:'No data found', confirm:'Confirm',
    password:'Password', status:'Status', createdAt:'Created',
    // Dashboard
    todayOrders:"Today's Orders", completed:'Completed', active:'Active',
    revenueCollected:'Revenue Collected', grossSales:'Gross Sales', gstCollected:'GST Collected',
    newOrders:'New Incoming Orders', roomDues:'Room Pending Dues', lowStock:'Low Stock Items',
    noNewOrders:'No new orders', noDues:'No pending dues', allStockOk:'All stock healthy',
    // Orders
    placeOrder:'Place Order', orderType:'Order Type', table:'Table', room:'Room',
    dineIn:'Dine-In', roomService:'Room Service', takeaway:'Takeaway',
    addItems:'Add Items', cart:'Cart', total:'Total', pay:'Pay',
    // Stale order warning (shown when creating order with old open orders)
    staleWarnTitle:'You have unfinished orders!',
    staleWarnBody:'There are open orders from more than 6 hours ago that are still unresolved.',
    staleWarnQuestion:'Do you want to mark them as completed before placing a new order?',
    staleWarnMarkAll:'Mark All Completed',
    staleWarnSkip:'Skip & Place Order',
    staleWarnClose:'Cancel',
    // Menu
    category:'Category', price:'Price', stock:'Stock', available:'Available',
    outOfStock:'Out of Stock', addItem:'Add Item', addCategory:'Add Category',
    menuItems:'Menu Items', categories:'Categories',
    noCategoryMsg:'Please create a category first before adding menu items.',
    createCategoryNow:'Create Category Now',
    // Rooms
    checkIn:'Check In', checkOut:'Check Out', ledger:'Ledger', settle:'Settle',
    occupied:'Occupied', vacant:'Vacant', maintenance:'Maintenance',
    guestName:'Guest Name', guestPhone:'Guest Phone',
    allRooms:'All', markVacant:'Mark Vacant',
    // Reports
    dailySales:'Daily Sales', itemWise:'Item-wise', gst:'GST Summary',
    payments:'Payments', inventory:'Inventory', roomDuesReport:'Room Dues',
    exportCSV:'Export CSV',
    // Staff
    addStaff:'Add Staff', staffAccounts:'Staff Accounts', name:'Name',
    email:'Email', role:'Role', createAccount:'Create Account',
    disableUser:'Disable', enableUser:'Enable',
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

  // ─────────────────────────────────────────
  // HINDI
  // ─────────────────────────────────────────
  hi: {
    // Nav
    dashboard:'डैशबोर्ड', orders:'ऑर्डर', menu:'मेनू', rooms:'कमरे',
    reports:'रिपोर्ट', staff:'स्टाफ', ops:'संचालन', signOut:'साइन आउट',
    // Common
    save:'बदलाव सहेजें', cancel:'रद्द करें', add:'जोड़ें', edit:'संपादित करें', delete:'हटाएं',
    loading:'लोड हो रहा है…', noData:'कोई डेटा नहीं मिला', confirm:'पुष्टि करें',
    password:'पासवर्ड', status:'स्थिति', createdAt:'बनाया गया',
    // Dashboard
    todayOrders:'आज के ऑर्डर', completed:'पूर्ण', active:'सक्रिय',
    revenueCollected:'प्राप्त राजस्व', grossSales:'कुल बिक्री', gstCollected:'GST वसूली',
    newOrders:'नए आने वाले ऑर्डर', roomDues:'कमरे के बकाया', lowStock:'कम स्टॉक आइटम',
    noNewOrders:'कोई नया ऑर्डर नहीं', noDues:'कोई बकाया नहीं', allStockOk:'सभी स्टॉक ठीक है',
    // Orders
    placeOrder:'ऑर्डर दें', orderType:'ऑर्डर प्रकार', table:'टेबल', room:'कमरा',
    dineIn:'डाइन-इन', roomService:'रूम सर्विस', takeaway:'टेकअवे',
    addItems:'आइटम जोड़ें', cart:'कार्ट', total:'कुल', pay:'भुगतान करें',
    // Stale order warning
    staleWarnTitle:'अधूरे ऑर्डर हैं!',
    staleWarnBody:'6 घंटे से अधिक पुराने कुछ ऑर्डर अभी भी खुले हैं।',
    staleWarnQuestion:'क्या आप नया ऑर्डर बनाने से पहले उन्हें पूर्ण करना चाहते हैं?',
    staleWarnMarkAll:'सभी पूर्ण करें',
    staleWarnSkip:'छोड़ें और ऑर्डर दें',
    staleWarnClose:'रद्द करें',
    // Menu
    category:'श्रेणी', price:'मूल्य', stock:'स्टॉक', available:'उपलब्ध',
    outOfStock:'स्टॉक समाप्त', addItem:'आइटम जोड़ें', addCategory:'श्रेणी जोड़ें',
    menuItems:'मेनू आइटम', categories:'श्रेणियां',
    noCategoryMsg:'कृपया पहले एक श्रेणी बनाएं।',
    createCategoryNow:'श्रेणी बनाएं',
    // Rooms
    checkIn:'चेक इन', checkOut:'चेक आउट', ledger:'लेजर', settle:'सेटल',
    occupied:'व्यस्त', vacant:'खाली', maintenance:'रखरखाव',
    guestName:'अतिथि का नाम', guestPhone:'अतिथि का फोन',
    allRooms:'सभी', markVacant:'खाली करें',
    // Reports
    dailySales:'दैनिक बिक्री', itemWise:'आइटम-वार', gst:'GST सारांश',
    payments:'भुगतान', inventory:'इन्वेंटरी', roomDuesReport:'कमरे के बकाया',
    exportCSV:'CSV निर्यात',
    // Staff
    addStaff:'स्टाफ जोड़ें', staffAccounts:'स्टाफ खाते', name:'नाम',
    email:'ईमेल', role:'भूमिका', createAccount:'खाता बनाएं',
    disableUser:'निष्क्रिय करें', enableUser:'सक्रिय करें',
    // Notifications
    staleOrdersTitle:'पिछले दिनों के लंबित ऑर्डर',
    staleOrdersMsg:'कल या उससे पहले के ऑर्डर अभी भी खुले हैं।',
    markCompleted:'पूर्ण के रूप में चिह्नित करें',
    reviewOrders:'समीक्षा करें',
    // Plan expiry
    planExpiredTitle:'प्लान समाप्त हो गया',
    planExpiredMsg:'आपकी सदस्यता समाप्त हो गई है। कृपया अपने व्यवस्थापक से संपर्क करें।',
    contactAdmin:'व्यवस्थापक से संपर्क करें',
    // Errors
    errorGeneric:'कुछ गलत हुआ। कृपया पुनः प्रयास करें।',
  },

  /*
   * TEMPLATE FOR ADDING NEW LANGUAGE — copy this block, rename 'xx', fill translations
   *
   * xx: {
   *   dashboard:'', orders:'', menu:'', rooms:'', reports:'', staff:'', signOut:'',
   *   save:'', cancel:'', add:'', edit:'', delete:'',
   *   loading:'', noData:'', confirm:'', password:'', status:'', createdAt:'',
   *   todayOrders:'', completed:'', active:'',
   *   ... (copy all keys from 'en' block above)
   * },
   */
};

const LangContext = createContext(null);

export function LangProvider({ children }) {
  const [lang, setLang] = useState(() => {
    const saved = localStorage.getItem('hpos_lang');
    // Only use saved lang if it's a supported language
    return (saved && T[saved]) ? saved : 'en';
  });

  function switchLang(newLang) {
    const l = newLang || (lang === 'en' ? 'hi' : 'en');
    if (!T[l]) { console.warn(`Language '${l}' not supported`); return; }
    setLang(l);
    localStorage.setItem('hpos_lang', l);
  }

  function setLanguage(langCode) {
    if (!T[langCode]) { console.warn(`Language '${langCode}' not supported`); return; }
    setLang(langCode);
    localStorage.setItem('hpos_lang', langCode);
  }

  function t(key) {
    return T[lang]?.[key] || T['en']?.[key] || key;
  }

  return (
    <LangContext.Provider value={{
      lang,
      setLang,
      switchLang,
      setLanguage,
      t,
      toggleLang: () => switchLang(),
      availableLanguages: LANGUAGES,
    }}>
      {children}
    </LangContext.Provider>
  );
}

export function useLang() {
  const ctx = useContext(LangContext);
  if (!ctx) {
    return {
      lang: 'en',
      setLang: () => {},
      switchLang: () => {},
      setLanguage: () => {},
      toggleLang: () => {},
      t: (key) => T['en']?.[key] || key,
      availableLanguages: LANGUAGES,
    };
  }
  return ctx;
}