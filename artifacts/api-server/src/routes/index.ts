import { Router, type IRouter } from "express";
import healthRouter from "./health";
import backtestRouter from "./backtest";

const router: IRouter = Router();

router.use(healthRouter);
router.use(backtestRouter);

export default router;
