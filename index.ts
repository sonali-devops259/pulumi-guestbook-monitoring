import * as pulumi from "@pulumi/pulumi";
import * as k8s from "@pulumi/kubernetes";

// Common app labels
const redisLeaderLabels = { app: "redis", role: "leader" };
const redisFollowerLabels = { app: "redis", role: "follower" };
const frontendLabels = { app: "guestbook", tier: "frontend" };

// Redis leader Deployment
const redisLeader = new k8s.apps.v1.Deployment("redis-leader", {
    metadata: {
        name: "redis-leader",
    },
    spec: {
        replicas: 1,
        selector: {
            matchLabels: redisLeaderLabels,
        },
        template: {
            metadata: {
                labels: redisLeaderLabels,
            },
            spec: {
                containers: [
                    {
                        name: "redis-leader",
                        image: "redis:6.0.5",
                        ports: [
                            {
                                containerPort: 6379,
                            },
                        ],
                    },
                ],
            },
        },
    },
});

// Redis leader Service
const redisLeaderService = new k8s.core.v1.Service("redis-leader", {
    metadata: {
        name: "redis-leader",
    },
    spec: {
        ports: [
            {
                port: 6379,
                targetPort: 6379,
            },
        ],
        selector: redisLeaderLabels,
    },
});

// Redis follower Deployment
const redisFollower = new k8s.apps.v1.Deployment("redis-follower", {
    metadata: {
        name: "redis-follower",
    },
    spec: {
        replicas: 2,
        selector: {
            matchLabels: redisFollowerLabels,
        },
        template: {
            metadata: {
                labels: redisFollowerLabels,
            },
            spec: {
                containers: [
                    {
                        name: "redis-follower",
                        image: "gcr.io/google_samples/gb-redisslave:v3",
                        ports: [
                            {
                                containerPort: 6379,
                            },
                        ],
                    },
                ],
            },
        },
    },
});

// Redis follower Service
const redisFollowerService = new k8s.core.v1.Service("redis-follower", {
    metadata: {
        name: "redis-follower",
    },
    spec: {
        ports: [
            {
                port: 6379,
                targetPort: 6379,
            },
        ],
        selector: redisFollowerLabels,
    },
});

// Guestbook frontend Deployment
const frontend = new k8s.apps.v1.Deployment("frontend", {
    metadata: {
        name: "frontend",
    },
    spec: {
        replicas: 2,
        selector: {
            matchLabels: frontendLabels,
        },
        template: {
            metadata: {
                labels: frontendLabels,
            },
            spec: {
                containers: [
                    {
                        name: "php-redis",
                        image: "gcr.io/google-samples/gb-frontend:v5",
                        ports: [
                            {
                                containerPort: 80,
                            },
                        ],
                        env: [
                            {
                                name: "GET_HOSTS_FROM",
                                value: "dns",
                            },
                        ],
                    },
                ],
            },
        },
    },
});

// Guestbook frontend Service
const frontendService = new k8s.core.v1.Service("frontend", {
    metadata: {
        name: "frontend",
    },
    spec: {
        type: "NodePort",
        ports: [
            {
                port: 80,
                targetPort: 80,
                nodePort: 30080,
            },
        ],
        selector: frontendLabels,
    },
});

// Pulumi outputs
export const frontendServiceName = frontendService.metadata.name;
export const frontendNodePort = 30080;

// Monitoring namespace
const monitoringNamespace = new k8s.core.v1.Namespace("monitoring", {
    metadata: {
        name: "monitoring",
    },
});

// Lightweight Prometheus using Helm
const prometheus = new k8s.helm.v3.Release("prometheus", {
    chart: "prometheus",
    namespace: monitoringNamespace.metadata.name,
    repositoryOpts: {
        repo: "https://prometheus-community.github.io/helm-charts",
    },
    values: {
        alertmanager: {
            enabled: false,
        },
        "prometheus-pushgateway": {
            enabled: false,
        },
        "prometheus-node-exporter": {
            enabled: false,
        },
        "kube-state-metrics": {
            enabled: true,
            resources: {
                requests: {
                    cpu: "50m",
                    memory: "64Mi",
                },
                limits: {
                    cpu: "100m",
                    memory: "128Mi",
                },
            },
        },
        server: {
            service: {
                type: "NodePort",
                nodePort: 30090,
            },
            resources: {
                requests: {
                    cpu: "100m",
                    memory: "256Mi",
                },
                limits: {
                    cpu: "500m",
                    memory: "512Mi",
                },
            },
        },
    },
}, {
    dependsOn: [monitoringNamespace],
});

// Grafana using Helm
const grafana = new k8s.helm.v3.Release("grafana", {
    chart: "grafana",
    namespace: monitoringNamespace.metadata.name,
    repositoryOpts: {
        repo: "https://grafana.github.io/helm-charts",
    },
    values: {
        adminUser: "admin",
        adminPassword: "admin123",
        service: {
            type: "NodePort",
            nodePort: 30030,
        },
        resources: {
            requests: {
                cpu: "100m",
                memory: "128Mi",
            },
            limits: {
                cpu: "300m",
                memory: "256Mi",
            },
        },
        datasources: {
            "datasources.yaml": {
                apiVersion: 1,
                datasources: [
                    {
                        name: "Prometheus",
                        type: "prometheus",
                        url: pulumi.interpolate`http://${prometheus.status.name}-server.monitoring.svc.cluster.local`,
                        
                        access: "proxy",
                        isDefault: true,
                    },
                ],
            },
        },
    },
}, {
    dependsOn: [monitoringNamespace, prometheus],
});

// Monitoring outputs
// Monitoring outputs
export const grafanaAdminUser = "admin";
export const grafanaAdminPassword = "admin123";
export const grafanaNodePort = 30030;
export const prometheusNodePort = 30090;

export const grafanaAccessCommand = grafana.status.name.apply(
    name => `minikube -p guestbook-monitoring service ${name} -n monitoring --url`
);

export const prometheusAccessCommand = prometheus.status.name.apply(
    name => `minikube -p guestbook-monitoring service ${name}-server -n monitoring --url`
);