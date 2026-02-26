/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "itty-router";
import type { D1Database, R2Bucket } from "@cloudflare/workers-types";

interface Env {
    DB_colegio: D1Database;
    PUBLICATION_BUCKET: R2Bucket;
}

const router = Router();

/**
 * GET /publications
 * Retorna todas las publicaciones de la tabla.
 */
router.get("/publications", async (request: Request, env: Env) => {
    try {
        const stmt = env.DB_colegio.prepare("SELECT * FROM publications");
        const result = await stmt.all();
        return new Response(JSON.stringify(result.results), {
            headers: { "Content-Type": "application/json" },
        });
    } catch (error) {
        return new Response(
            JSON.stringify({ error: (error as Error).message }),
            { status: 500, headers: { "Content-Type": "application/json" } }
        );
    }
});

/**
 * POST /publications
 * Crea una nueva publicación.
 * Se espera un formulario multipart/form-data con campos:
 * - image: Archivo de imagen.
 * - title: string.
 * - description: string.
 * - date: string en formato ISO).
 */
router.post("/publications", async (request: Request, env: Env) => {
    try {
        const formData = await request.formData();
        const file = formData.get("image") as File;
        const title = formData.get("title") as string;
        const description = formData.get("description") as string;
        const date = formData.get("date") as string;

        if (!file || !title || !description || !date) {
            return new Response(
                JSON.stringify({ error: "Faltan datos requeridos: image, title, description, date" }),
                { status: 400, headers: { "Content-Type": "application/json" } }
            );
        }

        // Validar que el archivo sea una imagen
        if (!file.type.startsWith("image/")) {
            return new Response(
                JSON.stringify({ error: "El archivo debe ser una imagen." }),
                { status: 400, headers: { "Content-Type": "application/json" } }
            );
        }

        // Generar un nombre único para la imagen
        const timestamp = Date.now();
        const extension = file.name.split('.').pop();
        const fileName = `${timestamp}-publication.${extension}`;

        // Convertir el archivo a ArrayBuffer
        const arrayBuffer = await file.arrayBuffer();

        // Subir la imagen a R2
        await env.PUBLICATION_BUCKET.put(fileName, arrayBuffer, {
            httpMetadata: { contentType: file.type },
        });

        // Construir la URL pública (reemplaza 'pub-XXXXXXXXXXXXX' con el identificador correcto)
        const imageUrl = `https://pub-0fd5181db247471c840d8c77db485b39.r2.dev/${fileName}`;

        // Insertar el registro en la tabla publications
        const stmtInsert = env.DB_colegio.prepare(
            "INSERT INTO publications (title, description, imageUrl, date) VALUES (?, ?, ?, ?)"
        );
        const result = await stmtInsert.bind(title, description, imageUrl, date).run();
        const lastRowId = (result.meta as any).last_row_id;

        return new Response(
            JSON.stringify({ success: true, lastRowId, url: imageUrl }),
            { headers: { "Content-Type": "application/json" } }
        );

    } catch (error) {
        console.error("Error en POST /publications:", error);
        return new Response(
            JSON.stringify({ error: (error as Error).message }),
            { status: 500, headers: { "Content-Type": "application/json" } }
        );
    }
});

/**
 * PUT /publications
 * Actualiza una publicación existente.
 * Se espera un formulario multipart/form-data o JSON con:
 * - id: number.
 * - title: string.
 * - description: string.
 * - date: string.
 * Opcionalmente, se puede enviar un campo "image" (File) para actualizar la imagen.
 */
router.put("/publications", async (request: Request, env: Env) => {
    try {
        // Intentamos parsear como formData primero
        let title: string, description: string, date: string, id: number, newImageUrl: string | null = null;
        let file: File | null = null;
        
        // Para soportar tanto multipart/form-data como JSON:
        const contentType = request.headers.get("Content-Type") || "";
        if (contentType.includes("multipart/form-data")) {
            const formData = await request.formData();
            id = Number(formData.get("id"));
            title = formData.get("title") as string;
            description = formData.get("description") as string;
            date = formData.get("date") as string;
            file = formData.get("image") as File;
        } else {
            const body = await request.json();
            id = Number(body.id);
            title = body.title;
            description = body.description;
            date = body.date;
            // En JSON, la imagen no se actualiza; se mantiene la antigua.
        }

        if (!id || !title || !description || !date) {
            return new Response(
                JSON.stringify({ error: "Faltan datos requeridos: id, title, description, date" }),
                { status: 400, headers: { "Content-Type": "application/json" } }
            );
        }

        // Si se proporcionó un nuevo archivo, actualizar la imagen:
        if (file) {
            // Validar que sea imagen
            if (!file.type.startsWith("image/")) {
                return new Response(
                JSON.stringify({ error: "El archivo debe ser una imagen." }),
                { status: 400, headers: { "Content-Type": "application/json" } }
                );
            }

            // Primero, obtener el registro actual para saber la URL de la imagen existente
            const stmtSelect = env.DB_colegio.prepare("SELECT imageUrl FROM publications WHERE id = ?");
            const record = await stmtSelect.bind(id).first() as { imageUrl: string } | null;
            if (record && record.imageUrl) {
                const oldUrl = record.imageUrl;
                const oldFileName = oldUrl.split("/").pop();
                if (oldFileName) {
                    // Eliminar la imagen antigua de R2
                    await env.PUBLICATION_BUCKET.delete(oldFileName);
                }
            }

            // Subir la nueva imagen
            const timestamp = Date.now();
            const extension = file.name.split('.').pop();
            const fileName = `${timestamp}-publication.${extension}`;
            const arrayBuffer = await file.arrayBuffer();
            await env.PUBLICATION_BUCKET.put(fileName, arrayBuffer, {
                httpMetadata: { contentType: file.type },
            });
            newImageUrl = `https://pub-0fd5181db247471c840d8c77db485b39.r2.dev/${fileName}`;
        }

        // Actualizar el registro en D1
        // Si se actualizó la imagen, incluir la nueva URL, de lo contrario, conservar la actual.
        let stmtUpdate;
        if (newImageUrl) {
            stmtUpdate = env.DB_colegio.prepare(
                "UPDATE publications SET title = ?, description = ?, imageUrl = ?, date = ? WHERE id = ?"
            );
            await stmtUpdate.bind(title, description, newImageUrl, date, id).run();
        } else {
            stmtUpdate = env.DB_colegio.prepare(
                "UPDATE publications SET title = ?, description = ?, date = ? WHERE id = ?"
            );
            await stmtUpdate.bind(title, description, date, id).run();
        }

        return new Response(
            JSON.stringify({ success: true, updatedId: id, newImageUrl }),
            { headers: { "Content-Type": "application/json" } }
        );

    } catch (error) {
        console.error("Error en PUT /publications:", error);
        return new Response(
            JSON.stringify({ error: (error as Error).message }),
            { status: 500, headers: { "Content-Type": "application/json" } }
        );
    }
});

/**
 * DELETE /publications/:id
 * Elimina una publicación y su imagen asociada.
 */
router.delete("/publications/:id", async ({ params }: { params: { id: string } }, env: Env) => {
    try {
        const { id } = params;
        if (!id) {
            return new Response(
                JSON.stringify({ error: "Falta el parámetro id" }),
                { status: 400, headers: { "Content-Type": "application/json" } }
            );
        }
        // Primero, obtener la URL de la imagen almacenada
        const stmtSelect = env.DB_colegio.prepare("SELECT imageUrl FROM publications WHERE id = ?");
        const record = await stmtSelect.bind(id).first() as { imageUrl: string } | null;;
        if (!record) {
            return new Response(JSON.stringify({ error: "Registro no encontrado" }), {
                status: 404,
                headers: { "Content-Type": "application/json" },
            });
        }
        const imageUrl: string = record.imageUrl;
        const fileName = imageUrl.split("/").pop();
        if (fileName) {
            // Eliminar la imagen de R2
            await env.PUBLICATION_BUCKET.delete(fileName);
        }
        // Eliminar el registro de D1
        const stmtDelete = env.DB_colegio.prepare("DELETE FROM publications WHERE id = ?");
        const result = await stmtDelete.bind(id).run();
        const changes = (result.meta as any).changes;
        return new Response(
            JSON.stringify({ success: true, changes }),
            { headers: { "Content-Type": "application/json" } }
        );
    } catch (error) {
        console.error("Error en DELETE /publications:", error);
        return new Response(
            JSON.stringify({ error: (error as Error).message }),
            { status: 500, headers: { "Content-Type": "application/json" } }
        );
    }
});

// Ruta por defecto
router.all("*", () => new Response("Ruta no encontrada", { status: 404 }));

export const config = {
    nodejs_compat: true,
};

export default router;
