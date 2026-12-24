// Thin REST routes: parse with the shared schemas, call a service, return its result.
import {
  addToCartInputSchema,
  formatIssues,
  menuInputSchema,
  placeOrderInputSchema,
  searchInputSchema,
} from "@twiggy/shared";
import { Router } from "express";
import type { z } from "zod";
import {
  type AuthDeps,
  currentUser,
  requireUser,
} from "../auth/require-user.js";
import { validationError } from "../http/errors.js";
import type { Commerce } from "../services/index.js";
import { STREAM_RETRY_MS } from "../services/order-stream.js";

function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data ?? {});
  if (!result.success) throw validationError(`${formatIssues(result.error)}.`);
  return result.data;
}

export function restaurantsRouter(deps: AuthDeps, commerce: Commerce): Router {
  const router = Router();
  router.use(requireUser(deps));
  router.get("/search", async (req, res) => {
    res.json(
      await commerce.search(
        currentUser(res),
        parse(searchInputSchema, req.query),
      ),
    );
  });
  router.get("/:id/menu", async (req, res) => {
    const { restaurant_id } = parse(menuInputSchema, {
      restaurant_id: req.params.id,
    });
    res.json(await commerce.menu(currentUser(res), restaurant_id));
  });
  return router;
}

export function cartRouter(deps: AuthDeps, commerce: Commerce): Router {
  const router = Router();
  router.use(requireUser(deps));
  router.get("/", async (_req, res) => {
    res.json(await commerce.viewCart(currentUser(res)));
  });
  router.post("/items", async (req, res) => {
    res.json(
      await commerce.addToCart(
        currentUser(res),
        parse(addToCartInputSchema, req.body),
      ),
    );
  });
  router.delete("/", async (_req, res) => {
    res.json(await commerce.clearCart(currentUser(res)));
  });
  return router;
}

export function ordersRouter(deps: AuthDeps, commerce: Commerce): Router {
  const router = Router();
  router.use(requireUser(deps));
  router.post("/preview", async (_req, res) => {
    res.json(await commerce.preview(currentUser(res)));
  });
  router.post("/", async (req, res) => {
    res
      .status(201)
      .json(
        await commerce.place(
          currentUser(res),
          parse(placeOrderInputSchema, req.body),
        ),
      );
  });
  router.get("/", async (_req, res) => {
    res.json(await commerce.listOrders(currentUser(res)));
  });
  router.get("/:id", async (req, res) => {
    res.json(await commerce.track(currentUser(res), req.params.id));
  });
  // Live tracking (G3): Server-Sent Events. The order is loaded first, so an unknown id is a normal JSON error.
  router.get("/:id/stream", async (req, res) => {
    const user = currentUser(res);
    const first = await commerce.track(user, req.params.id);
    res.status(200).set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    res.write(`retry: ${STREAM_RETRY_MS}\n\n`);
    let isClosed = false;
    let wake: (() => void) | null = null;
    res.on("close", () => {
      isClosed = true;
      wake?.();
    });
    try {
      await commerce.streamOrder(user, first.order_id, first, {
        send: (event, data) => {
          if (!isClosed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        },
        // Ends early when the client goes away, so a closed stream does not keep the function running.
        sleep: (ms) =>
          new Promise<void>((resolve) => {
            const timer = setTimeout(done, ms);
            function done() {
              clearTimeout(timer);
              wake = null;
              resolve();
            }
            wake = done;
          }),
        isClosed: () => isClosed,
      });
    } catch {
      if (!isClosed)
        res.write(
          `event: paused\ndata: ${JSON.stringify({ code: "INTERNAL_ERROR", message: "Tracking paused for a moment. It reconnects by itself." })}\n\n`,
        );
    } finally {
      res.end();
    }
  });
  router.post("/:id/cancel", async (req, res) => {
    res.json(await commerce.cancel(currentUser(res), req.params.id));
  });
  return router;
}
