export const config = {
  runtime: 'edge'
};

export default async function handler(req: Request) {
  // Obtenemos parámetros de la URL, si fuese necesario
  const { searchParams } = new URL(req.url);

  // Puedes leer encabezados, método, body, etc. usando la API Fetch nativa
  const userAgent = req.headers.get("user-agent") || "Desconocido";

  return new Response(
    JSON.stringify({
      message: "Hola desde Next.js (Edge Runtime) en Cloudflare!",
      userAgent: userAgent,
      paramDemo: searchParams.get("demo") || null,
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
}