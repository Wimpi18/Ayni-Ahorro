# Ayni Ahorro

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Astro, solicitado por el usuario. Landing estática con formulario conectado directamente a Supabase. El usuario proporcionará las variables de entorno. Destino de despliegue pendiente.

## Users

Personas en Bolivia que conocen el pasanaco y dejaron de participar por estafas, retrasos o falta de un grupo de confianza.

## Product Purpose

Presentar Ayni Ahorro, resolver dudas (con el chat del agente) y llevar a las personas a registrarse en la app. Si no está definido el enlace de registro, capta correos para la lista de espera.

## Positioning

Recuperar la confianza en el pasanaco mediante personas verificadas, claridad en los turnos y mejor coordinación del grupo. No es un banco ni una billetera digital.

## Operating Context

Los participantes de un pasanaco aportan periódicamente y reciben el fondo del grupo por turnos. La plataforma propuesta digitaliza su coordinación.

## Capabilities and Constraints

- Estado: la app está abierta al registro (piloto). La fuente de verdad del producto es la spec y los ADR del repo `Ayni-Ahorro-MVP`; los datos que se muestran aquí y los que usa el agente (`supabase/functions/_shared/agente/conocimiento.ts`) deben coincidir con ella.
- Grupos del piloto: 5 personas, Bs 100 por semana, pozo de Bs 400. Pagos directos entre jugadores al QR de quien cobra; Ayni no recibe las cuotas.
- Comisión única por ciclo según el turno (Bs 28 a Bs 12). Ayni cubre las cuotas de los jugadores que expulsa.
- No prometer débitos automáticos, ausencia de estafas ni rentabilidad, ni usar "garantía", "seguro" o "interés" (revisión legal pendiente).
- Guardar inscripciones en Supabase. Credenciales públicas pendientes de entrega; las claves privadas nunca pertenecen al navegador.
- Contenido centralizado y sencillo de actualizar sin editar componentes.

## Brand Commitments

- Nombre confirmado: Ayni Ahorro (singular).
- Logo proporcionado: `Logo Ayni Ahorro.jpeg`.
- Paleta vinculante: azul #151B47, verde #4DB889, amarillo #FBC339, fondo #FAFAFA, texto #181818.
- Landing breve, sencilla y sin redundancia: menos es más.
- Español cercano y claro, con el término local «pasanaco».

## Evidence on Hand

Logo original y documento de propuesta de negocio proporcionados por el usuario. No se han aportado testimonios, métricas reales, capturas de un producto operativo ni aliados confirmados. Las metas del plan no son resultados.

## Product Principles

1. Explicar el beneficio antes que la estructura de negocio.
2. Diferenciar propuesta en desarrollo de servicio disponible.
3. Reducir la fricción para expresar interés.
4. Mantener contenido y configuración fáciles de cambiar.

## Open Decisions

Mecanismo de pago, condiciones operativas finales, comisiones, fecha de lanzamiento, dominio y alojamiento. El formulario pedirá correo solamente como recomendación de implementación; no se requiere identidad para la lista de espera.
