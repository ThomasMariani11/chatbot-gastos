import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CATEGORY_NAMES,
  CATEGORY_RULES,
  categoryFamily,
  categoryFor,
  categoryPromptLines,
  reclassTarget,
  sqlPatternFor,
} from "../supabase/functions/whatsapp-webhook/category-rules.ts";

describe("catálogo de categorías", () => {
  it("tiene 22 gastos y 9 ingresos con los nombres esperados", () => {
    expect(CATEGORY_NAMES.expense).toHaveLength(22);
    expect(CATEGORY_NAMES.income).toHaveLength(9);
    for (const name of [
      "Alimentación", "Transporte", "Servicios", "Vivienda", "Salud",
      "Educación", "Ocio", "Compras", "Impuestos", "Deudas", "Otros",
      "Suscripciones", "Restaurantes y delivery", "Auto", "Tecnología",
      "Hogar", "Hijos", "Cuidado personal", "Deporte", "Mascotas", "Viajes",
      "Regalos y donaciones",
    ]) expect(CATEGORY_NAMES.expense).toContain(name);
    for (const name of [
      "Sueldo", "Freelance", "Ventas", "Rendimientos", "Alquileres",
      "Reintegros", "Regalos", "Jubilación y asignaciones", "Otros",
    ]) expect(CATEGORY_NAMES.income).toContain(name);
  });

  it("clasifica con la primera regla que coincide", () => {
    expect(categoryFor("Netflix", "expense")).toBe("Suscripciones");
    expect(categoryFor("PedidosYa", "expense")).toBe("Restaurantes y delivery");
    expect(categoryFor("Cochera", "expense")).toBe("Auto");
    expect(categoryFor("Creatina", "expense")).toBe("Deporte");
    expect(categoryFor("Veterinaria", "expense")).toBe("Mascotas");
    expect(categoryFor("Supermercado", "expense")).toBe("Alimentación");
    expect(categoryFor("Nafta", "expense")).toBe("Transporte");
    expect(categoryFor("Varios", "expense")).toBe("Otros");
    expect(categoryFor("Alquiler", "income")).toBe("Alquileres");
    expect(categoryFor("Jubilación", "income")).toBe(
      "Jubilación y asignaciones",
    );
  });

  it("reclassTarget exige una sola coincidencia y categoría nueva", () => {
    expect(reclassTarget("Netflix", "expense")).toBe("Suscripciones");
    expect(reclassTarget("Super y café", "expense")).toBeNull();
    expect(reclassTarget("Nafta y lavadero", "expense")).toBeNull();
    expect(reclassTarget("Supermercado", "expense")).toBeNull();
    expect(reclassTarget("Varios", "expense")).toBeNull();
  });

  it("resuelve la familia de cada categoría", () => {
    expect(categoryFamily("Restaurantes y delivery", "expense")).toBe(
      "Alimentación",
    );
    expect(categoryFamily("Tecnología", "expense")).toBe("Compras");
  });

  it("genera el patrón SQL con límites de palabra de Postgres", () => {
    const mascotas = CATEGORY_RULES.find((r) => r.name === "Mascotas")!;
    expect(sqlPatternFor(mascotas)).toBe(
      "\\y(veterinaria|veterinario|balanceado|pet shop|petshop|mascota|mascotas|perro|gato|piedritas|antipulgas)\\y",
    );
  });

  it("el prompt lista todas las categorías", () => {
    const lines = categoryPromptLines();
    for (const name of [...CATEGORY_NAMES.expense, ...CATEGORY_NAMES.income]) {
      expect(lines).toContain(name);
    }
  });
});

describe("prompt de IA", () => {
  it("usa el catálogo compartido y no la lista fija", () => {
    const src = readFileSync("supabase/functions/whatsapp-webhook/gemini.ts", "utf8");
    expect(src).toContain("${categoryPromptLines()}");
    expect(src).not.toContain("* Gasto: Alimentación, Transporte, Vivienda");
  });
});

describe("palabras clave ampliadas (guardado directo, 13/12/2026)", () => {
  it("cada palabra clave clasifica en su propia categoría (ninguna queda tapada por otra regla)", () => {
    const shadowed: string[] = [];
    for (const r of CATEGORY_RULES) {
      for (const keyword of r.keywords) {
        const found = categoryFor(keyword, r.kind);
        if (found !== r.name) shadowed.push(`${r.kind}: "${keyword}" → ${found} (esperado ${r.name})`);
      }
    }
    expect(shadowed).toEqual([]);
  });

  it("ninguna palabra clave se repite en dos categorías del mismo tipo", () => {
    const seen = new Map<string, string>();
    const repeated: string[] = [];
    for (const r of CATEGORY_RULES) {
      for (const keyword of r.keywords) {
        const key = `${r.kind}|${keyword}`;
        if (seen.has(key)) repeated.push(`${key} en ${seen.get(key)} y ${r.name}`);
        seen.set(key, r.name);
      }
    }
    expect(repeated).toEqual([]);
  });

  it("conceptos comunes que antes caían en Otros", () => {
    for (const [concept, kind, category] of [
      ["Propina", "expense", "Restaurantes y delivery"],
      ["ABL", "expense", "Impuestos"],
      ["Multa de tránsito", "expense", "Impuestos"],
      ["Prepaga", "expense", "Salud"],
      ["Obra social", "expense", "Salud"],
      ["Verduras", "expense", "Alimentación"],
      ["Remís", "expense", "Transporte"],
      ["Útiles", "expense", "Educación"],
      ["Entradas", "expense", "Ocio"],
      ["Taller mecánico", "expense", "Auto"],
      ["Comida del perro", "expense", "Mascotas"],
      ["Honorarios", "income", "Freelance"],
      ["Jornal", "income", "Sueldo"],
    ] as const) {
      expect(categoryFor(concept, kind), concept).toBe(category);
    }
  });

  it("café con leche sigue siendo Restaurantes y delivery, no Alimentación", () => {
    expect(categoryFor("Café con leche", "expense")).toBe("Restaurantes y delivery");
  });
});
