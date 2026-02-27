import { createContext, useContext, useState } from "react";

const LangContext = createContext();

export const LangProvider = ({ children }) => {
  const [lang, setLang] = useState("en");

  const toggleLang = () => {
    setLang((prev) => (prev === "en" ? "hi" : "en"));
  };

  return (
    <LangContext.Provider value={{ lang, setLang, toggleLang }}>
      {children}
    </LangContext.Provider>
  );
};

export const useLang = () => {
  return (
    useContext(LangContext) || {
      lang: "en",
      setLang: () => {},
      toggleLang: () => {},
      t: (key) => key   // 👈 ADD THIS
    }
  );
};