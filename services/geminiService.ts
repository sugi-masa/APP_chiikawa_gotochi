
import { GoogleGenAI, Type } from "@google/genai";

// Lazily initialize: constructing GoogleGenAI without an API key throws
// in the browser, which would white-screen the whole app on hosts where
// no key is configured (e.g. GitHub Pages). AI suggestions are optional.
const getAi = (): GoogleGenAI | null =>
  process.env.API_KEY ? new GoogleGenAI({ apiKey: process.env.API_KEY }) : null;

export interface SuggestedGoods {
  name: string;
  category: string;
}

export const suggestGoodsForPrefecture = async (prefectureName: string): Promise<SuggestedGoods[]> => {
  const ai = getAi();
  if (!ai) return [];

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Suggest 3 unique souvenir goods items for the Japanese prefecture "${prefectureName}". For each, provide a name and a broad category. These should be things that could realistically have merchandise like keychains or plushies.`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              category: { type: Type.STRING }
            },
            required: ["name", "category"]
          }
        }
      }
    });

    // response.text is a property, use it directly
    return JSON.parse(response.text || "[]");
  } catch (error) {
    console.error("Gemini Error:", error);
    return [];
  }
};
