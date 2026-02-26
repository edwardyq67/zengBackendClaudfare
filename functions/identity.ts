/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "itty-router";
import type { D1Database } from "@cloudflare/workers-types";

interface Env {
    DB_colegio: D1Database;
}

const router = Router();

/**
 * GET: Retorna todos los registros de la tabla 'identity'
 */
router.get("/identity", async (request: Request, env: Env) => {
    try {
        const stmt = env.DB_colegio.prepare("SELECT * FROM identity");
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
 * POST: Inserta un nuevo registro en la tabla 'identity'
 * Espera un JSON con "title" y "description"
 */
router.post("/identity", async (request: Request, env: Env) => {
    try {
        const body = await request.json();
        const { title, description } = body;
        if (!title || !description) {
            return new Response(
                JSON.stringify({ error: "Faltan datos requeridos: title, description" }),
                { status: 400, headers: { "Content-Type": "application/json" } }
            );
        }
        const stmt = env.DB_colegio.prepare(
            "INSERT INTO identity (title, description) VALUES (?, ?)"
        );
        const result = await stmt.bind(title, description).run();
        // Accedemos al último ID insertado desde result.meta (utilizando un type cast)
        const lastRowId = (result.meta as any).last_row_id;
        return new Response(
            JSON.stringify({ success: true, lastRowId }),
            { headers: { "Content-Type": "application/json" } }
        );
    } catch (error) {
        return new Response(
            JSON.stringify({ error: (error as Error).message }),
            { status: 500, headers: { "Content-Type": "application/json" } }
        );
    }
});

/**
 * PUT: Actualiza un registro existente en la tabla 'identity'
 * Espera un JSON con "id", "title" y "description"
 */
router.put("/identity", async (request: Request, env: Env) => {
    try {
        const body = await request.json();
        const { id, title, description } = body;
        if (!id || !title || !description) {
            return new Response(
                JSON.stringify({ error: "Faltan datos requeridos: id, title, description" }),
                { status: 400, headers: { "Content-Type": "application/json" } }
            );
        }
        const stmt = env.DB_colegio.prepare(
            "UPDATE identity SET title = ?, description = ? WHERE id = ?"
        );
        const result = await stmt.bind(title, description, id).run();
        const changes = (result.meta as any).changes;
        return new Response(
            JSON.stringify({ success: true, changes }),
            { headers: { "Content-Type": "application/json" } }
        );
    } catch (error) {
        return new Response(
            JSON.stringify({ error: (error as Error).message }),
            { status: 500, headers: { "Content-Type": "application/json" } }
        );
    }
});

/**
 * DELETE: Elimina un registro de la tabla 'identity'
 * Se espera recibir el id como parámetro en la URL: /identity/:id
 */
router.delete("/identity/:id", async ({ params }: { params: { id: string } }, env: Env) => {
    try {
        const { id } = params;
        if (!id) {
            return new Response(
                JSON.stringify({ error: "Falta el parámetro id" }),
                { status: 400, headers: { "Content-Type": "application/json" } }
            );
        }
        const stmt = env.DB_colegio.prepare("DELETE FROM identity WHERE id = ?");
        const result = await stmt.bind(id).run();
        const changes = (result.meta as any).changes;
            return new Response(
            JSON.stringify({ success: true, changes }),
            { headers: { "Content-Type": "application/json" } }
        );
    } catch (error) {
            return new Response(
            JSON.stringify({ error: (error as Error).message }),
            { status: 500, headers: { "Content-Type": "application/json" } }
        );
    }
});

// Ruta para manejar cualquier otra solicitud
router.all("*", () => new Response("Ruta no encontrada", { status: 404 }));

export const config = {
    nodejs_compat: true,
};

export default router;
