import { createRouter, createWebHistory } from "vue-router";

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", name: "dashboard", component: () => import("./views/DashboardView.vue") },
    { path: "/requests", name: "requests", component: () => import("./views/RequestsView.vue") },
    { path: "/requests/:rid", name: "request", component: () => import("./views/RequestView.vue"), props: true },
    { path: "/routes", name: "routes", component: () => import("./views/RoutesView.vue") },
    { path: "/route", name: "route", component: () => import("./views/RouteView.vue") },
    { path: "/classes", name: "classes", component: () => import("./views/ClassesView.vue") },
    { path: "/functions", name: "functions", component: () => import("./views/FunctionsView.vue") },
    { path: "/function", name: "function", component: () => import("./views/FunctionView.vue") },
    { path: "/flame", name: "flame", component: () => import("./views/FlameView.vue") },
    { path: "/queries", name: "queries", component: () => import("./views/QueriesView.vue") },
    { path: "/query", name: "query", component: () => import("./views/QueryView.vue") },
    { path: "/io", name: "io", component: () => import("./views/IoView.vue") },
    { path: "/live", name: "live", component: () => import("./views/LiveView.vue") },
  ],
});
