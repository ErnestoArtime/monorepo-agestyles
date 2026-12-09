import type { DescribeInput } from "../src/draft";

/**
 * Bench of products for the text generator. Each case says what is known about the product; the
 * checker flags anything the text adds on top. «poco» cases give almost nothing on purpose: the
 * right answer is a short, plain text, not an invented one.
 */
export type EvalCase = { id: string; grupo: string; input: DescribeInput };

export const CASES: EvalCase[] = [
  {
    id: "ropa-completa",
    grupo: "Ropa",
    input: {
      title: "Camiseta Nike negra",
      brand: "Nike",
      category: "Camisetas",
      notes: "Talla M, 100% algodón, cuello redondo",
    },
  },
  { id: "ropa-poco", grupo: "Ropa", input: { title: "Camiseta blanca" } },
  {
    id: "ropa-tono-tecnico",
    grupo: "Ropa",
    input: {
      title: "Pantalón deportivo",
      brand: "Adidas",
      notes: "Talla L, poliéster, bolsillos con cremallera",
      tone: "technical",
    },
  },
  {
    id: "calzado-completo",
    grupo: "Calzado",
    input: {
      title: "Zapatillas running",
      brand: "Puma",
      category: "Calzado",
      notes: "Número 42, suela de goma, color gris",
    },
  },
  { id: "calzado-poco", grupo: "Calzado", input: { title: "Chancletas" } },
  {
    id: "tel-completo",
    grupo: "Electrónica",
    input: {
      title: "Samsung Galaxy A15",
      brand: "Samsung",
      category: "Teléfonos",
      notes: "128 GB, 4 GB de RAM, pantalla de 6,5 pulgadas, color azul",
    },
  },
  { id: "tel-poco", grupo: "Electrónica", input: { title: "Teléfono Xiaomi" } },
  {
    id: "auriculares",
    grupo: "Electrónica",
    input: {
      title: "Auriculares inalámbricos",
      category: "Audio",
      notes: "Bluetooth 5.3, caja de carga incluida",
      tone: "direct",
    },
  },
  {
    id: "cargador",
    grupo: "Electrónica",
    input: { title: "Cargador USB-C", notes: "20 W, cable de 1 metro" },
  },
  {
    id: "ventilador",
    grupo: "Hogar",
    input: {
      title: "Ventilador de pie",
      brand: "Orbegozo",
      notes: "3 velocidades, altura regulable, 45 W",
    },
  },
  {
    id: "olla",
    grupo: "Hogar",
    input: {
      title: "Olla a presión",
      category: "Cocina",
      notes: "6 litros, acero inoxidable, válvula de seguridad",
    },
  },
  {
    id: "sabanas",
    grupo: "Hogar",
    input: { title: "Juego de sábanas", notes: "Cama de 135 cm, 3 piezas" },
  },
  {
    id: "taladro",
    grupo: "Herramientas",
    input: { title: "Taladro percutor", brand: "Bosch", notes: "750 W, maletín con 10 brocas" },
  },
  {
    id: "destornilladores",
    grupo: "Herramientas",
    input: { title: "Set de destornilladores", notes: "24 piezas" },
  },
  {
    id: "aceite",
    grupo: "Alimentos",
    input: { title: "Aceite de oliva", brand: "Carbonell", notes: "Botella de 1 litro" },
  },
  { id: "arroz-poco", grupo: "Alimentos", input: { title: "Arroz" } },
  {
    id: "croquetas-poco",
    grupo: "Alimentos",
    input: { title: "Café molido", notes: "Paquete de 250 g" },
  },
  {
    id: "crema",
    grupo: "Belleza",
    input: { title: "Crema hidratante facial", brand: "Nivea", notes: "Tarro de 50 ml" },
  },
  {
    id: "perfume",
    grupo: "Belleza",
    input: { title: "Perfume para hombre", notes: "Frasco de 100 ml" },
  },
  {
    id: "mochila",
    grupo: "Accesorios",
    input: { title: "Mochila escolar", notes: "Color azul, dos compartimentos" },
  },
  {
    id: "bici-con-medidas",
    grupo: "Deportes",
    input: {
      title: "Bicicleta de montaña",
      notes: "Rueda de 26 pulgadas, 21 velocidades, cuadro de aluminio",
    },
  },
  {
    id: "juguete",
    grupo: "Juguetes",
    input: { title: "Muñeca articulada", notes: "30 cm, incluye dos vestidos" },
  },
  { id: "nombre-ambiguo", grupo: "Ambiguos", input: { title: "Pro Max" } },
  {
    id: "precio-en-notas",
    grupo: "Ambiguos",
    input: { title: "Reloj de pulsera", notes: "Resistente al agua, correa de cuero, 35 USD" },
  },
];
