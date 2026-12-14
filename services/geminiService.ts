
import { GoogleGenAI, Type } from "@google/genai";

// Initialize with process.env.API_KEY directly as per guidelines
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

export interface SuggestedGoods {
  name: string;
  category: string;
}

export const suggestGoodsForPrefecture = async (prefectureName: string): Promise<SuggestedGoods[]> => {
  if (!process.env.API_KEY) return [];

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
