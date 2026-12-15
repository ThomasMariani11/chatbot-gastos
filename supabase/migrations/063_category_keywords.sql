-- 063: palabras clave ampliadas de las categorías (guardado directo, 13/12/2026).
-- category-rules.ts sumó palabras para que conceptos comunes ("propina", "abl", "prepaga",
-- "verduras", "remís", "útiles"…) no caigan en "Otros". La reclasificación de 048 usa una copia
-- en public.category_reclass_rules que debe coincidir byte a byte con el catálogo del webhook
-- (tests/category-reclassification-sql.test.ts). Esta migración solo actualiza esos patrones:
-- no reclasifica movimientos, no cambia categorías, funciones ni permisos.
-- La reclasificación sigue ejecutándose solo por la vía de SQL de producción autorizada.
begin;
set local lock_timeout = '5s';

do $migration$
declare
  expected constant integer := 29;
  changed integer;
begin
  if (select count(*) from public.category_reclass_rules) <> expected then
    raise exception 'M063_RULES_UNEXPECTED';
  end if;
  update public.category_reclass_rules r
     set pattern = v.pattern
    from (values
    ('expense', E'Suscripciones', E'\\y(netflix|spotify|disney|hbo|prime video|youtube premium|icloud|chatgpt|suscripcion|suscripciones)\\y'),
    ('expense', E'Restaurantes y delivery', E'\\y(restaurant|restaurante|restaurantes|pedidosya|rappi|mcdonalds|mostaza|burger|cafe|cafes|cafeteria|bar|parrilla|pizza|pizzeria|sushi|helado|heladeria|delivery|propina|propinas|empanada|empanadas|hamburguesa|hamburguesas|lomito|lomitos|cerveceria|starbucks|havanna|kfc|tenedor libre)\\y'),
    ('expense', E'Auto', E'\\y(auto|mecanico|gomeria|cubiertas|neumaticos|service del auto|seguro del auto|seguro auto|lavadero|lavado del auto|cochera|estacionamiento|vtv|repuesto|repuestos|taller mecanico|alineacion|balanceo|chapista|grua|cambio de aceite)\\y'),
    ('expense', E'Tecnología', E'\\y(tecnologia|celular|notebook|computadora|laptop|tablet|auriculares|cargador|teclado|monitor|iphone|mouse|impresora|televisor|smartwatch|pendrive|parlante|router)\\y'),
    ('expense', E'Hogar', E'\\y(hogar|mueble|muebles|colchon|heladera|lavarropas|microondas|electrodomestico|electrodomesticos|ferreteria|pintura|plomero|electricista|lavandina|detergente|articulos de limpieza|lampara|lamparas|sabanas|toallas|vajilla|bazar|cortinas|gasista|cerrajero|jardinero|mudanza|sodimac|empleada domestica)\\y'),
    ('expense', E'Hijos', E'\\y(hijo|hijos|panales|juguete|juguetes|jugueteria|ninera|guarderia|panal|mamadera|cochecito)\\y'),
    ('expense', E'Cuidado personal', E'\\y(cuidado personal|peluqueria|barberia|corte de pelo|perfumeria|perfume|cosmetica|maquillaje|manicura|depilacion|spa|masaje|masajes|tintura|shampoo|desodorante|estetica|cosmetologa)\\y'),
    ('expense', E'Deporte', E'\\y(deporte|deportes|gimnasio|gym|cancha|padel|natacion|creatina|suplemento|suplementos|proteina|proteinas|futbol|yoga|pilates|crossfit|entrenador|bici|bicicleta|club)\\y'),
    ('expense', E'Mascotas', E'\\y(veterinaria|veterinario|balanceado|pet shop|petshop|mascota|mascotas|perro|gato|piedritas|antipulgas)\\y'),
    ('expense', E'Viajes', E'\\y(viaje|viajes|pasaje aereo|pasajes aereos|vuelo|vuelos|hotel|hostel|airbnb|booking|excursion|despegar|aerolineas|alojamiento|cabana|camping|valija|equipaje)\\y'),
    ('expense', E'Regalos y donaciones', E'\\y(regalo|regalos|donacion|donaciones)\\y'),
    ('expense', E'Alimentación', E'\\y(super|supermercado|chango|coto|vea|dia|disco|carrefour|almacen|verduleria|carniceria|panaderia|comida|almuerzo|cena|merienda|desayuno|facturas|kiosco|caramelos|verdura|verduras|fruta|frutas|carne|pollo|leche|pan|fiambreria|dietetica|mayorista|jumbo|makro|changomas|diarco|vital|walmart|mercaderia)\\y'),
    ('expense', E'Transporte', E'\\y(nafta|combustible|ypf|shell|axion|uber|cabify|didi|taxi|colectivo|subte|tren|peaje|sube|remis|combi|micro|bondi|omnibus)\\y'),
    ('expense', E'Servicios', E'\\y(luz|gas|agua|internet|wifi|fibertel|telecentro|flow|cable|claro|personal|movistar|expensas|edenor|edesur|metrogas|telefono|aysa|camuzzi|directv|abono|recarga)\\y'),
    ('expense', E'Vivienda', E'\\y(alquiler|inmobiliaria|hipoteca)\\y'),
    ('expense', E'Salud', E'\\y(farmacia|remedio|medicamento|medico|doctor|dentista|odontologo|psicologo|consulta|analisis|optica|prepaga|obra social|osde|swiss medical|galeno|kinesiologo|kinesiologia|guardia|lentes|anteojos|vacuna|terapia|ibuprofeno)\\y'),
    ('expense', E'Educación', E'\\y(colegio|facultad|universidad|curso|taller|capacitacion|libro|apunte|utiles|ingles|clase|clases|profesor|profesora|matricula|fotocopias|academia)\\y'),
    ('expense', E'Ocio', E'\\y(cine|teatro|boliche|recital|salida|cerveza|juego|steam|playstation|entrada|entradas|show|concierto|museo|birra|fernet|vino|bowling|karaoke)\\y'),
    ('expense', E'Compras', E'\\y(ropa|zapatillas|remera|pantalon|shopping|zapatos|camisa|buzo|campera|shein|temu|amazon|zapateria|cartera|mochila|medias|jean|vestido|malla)\\y'),
    ('expense', E'Impuestos', E'\\y(afip|rentas|monotributo|arba|iibb|impuesto|tasa|patente|abl|arca|multa|multas|fotomulta|ganancias|bienes personales|municipal)\\y'),
    ('expense', E'Deudas', E'\\y(prestamo|tarjeta|deuda)\\y'),
    ('income', E'Sueldo', E'\\y(sueldo|salario|haberes|quincena|aguinaldo|bono|jornal)\\y'),
    ('income', E'Freelance', E'\\y(freelance|diseno|proyecto|cliente|honorarios|changa|changas)\\y'),
    ('income', E'Ventas', E'\\y(venta|mercadolibre|ventas)\\y'),
    ('income', E'Rendimientos', E'\\y(plazo fijo|intereses|dividendos|rendimiento|rendimientos|fci)\\y'),
    ('income', E'Alquileres', E'\\y(alquiler|alquileres|inquilino)\\y'),
    ('income', E'Reintegros', E'\\y(reintegro|reintegros|reembolso|devolucion|cashback)\\y'),
    ('income', E'Regalos', E'\\y(regalo|regalos|regalaron)\\y'),
    ('income', E'Jubilación y asignaciones', E'\\y(jubilacion|pension|auh|asignacion|asignaciones|anses|subsidio|beca)\\y')
    ) as v(kind, name, pattern)
   where r.kind = v.kind::public.transaction_kind and r.name = v.name;
  get diagnostics changed = row_count;
  if changed <> expected then
    raise exception 'M063_RULES_NOT_UPDATED %', changed;
  end if;
end;
$migration$;

-- Verificación: la tabla sigue cerrada para los clientes.
do $verify$
begin
  if has_table_privilege('anon', 'public.category_reclass_rules', 'select')
     or has_table_privilege('authenticated', 'public.category_reclass_rules', 'select') then
    raise exception 'M063_PERMISOS';
  end if;
  if position('propina' in (select pattern from public.category_reclass_rules
                             where kind = 'expense' and name = 'Restaurantes y delivery')) = 0 then
    raise exception 'M063_NO_APLICADA';
  end if;
end;
$verify$;

commit;
