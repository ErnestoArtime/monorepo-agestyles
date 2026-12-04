import {
  LIMIT_KEYS,
  LIMIT_LABEL,
  MODULES,
  MODULE_GROUP_LABEL,
  limitLabel,
  planPriceLabel,
  type ModuleGroup,
} from "@agestyles/api-client/plans";
import { Icon } from "@agestyles/icons";
import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { useBusinessTheme, type BusinessTheme } from "../hooks/use-business-theme";
import { usePlan } from "../hooks/use-plan";

const GROUPS = Object.keys(MODULE_GROUP_LABEL) as ModuleGroup[];

/** «12 dic 2026». */
const dateLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });

/**
 * «Mi plan» (AG-82): what the store's plan includes, what it does not, and its limits. Read only:
 * the administration assigns plans. The catalog, orders, store information, team and sharing
 * the store are always included and are not listed as modules.
 */
export default function MyPlanScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { access, error, reload } = usePlan();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void reload().finally(() => setLoading(false));
    // Fresh on every visit (the administration may have changed it); only once per visit.
  }, []); // eslint-disable-line

  return (
    <OperationList
      title="Mi plan"
      subtitle="Lo que incluye tu tienda y sus límites."
      loading={loading && !access}
      error={error && !access ? "No se pudo cargar tu plan." : ""}
      onRefresh={() => void reload()}
    >
      <Stack.Screen options={{ title: "Mi plan" }} />
      {access ? (
        <>
          <Section title="Tu plan">
            <View style={styles.block}>
              <Text style={styles.name}>{access.plan.name}</Text>
              {access.plan.description ? (
                <Text style={styles.hint}>{access.plan.description}</Text>
              ) : null}
              {!access.unrestricted ? (
                <Text style={styles.label}>{planPriceLabel(access.plan)}</Text>
              ) : null}
              {access.ends_at ? (
                <Text style={styles.hint}>Vigente hasta el {dateLabel(access.ends_at)}.</Text>
              ) : null}
              <Text style={styles.hint}>
                El catálogo, los pedidos, el inventario, la información de la tienda, el equipo y
                compartir tu tienda están siempre incluidos. Para cambiar de plan, habla con
                AgeStyles.
              </Text>
            </View>
          </Section>

          <Section title="Límites">
            <View style={styles.block}>
              {LIMIT_KEYS.map((key) => (
                <View key={key} style={styles.line}>
                  <Text style={styles.text}>{LIMIT_LABEL[key]}</Text>
                  <Text style={styles.label}>{limitLabel(access.limits[key])}</Text>
                </View>
              ))}
            </View>
          </Section>

          {GROUPS.map((group) => (
            <Section key={group} title={MODULE_GROUP_LABEL[group]}>
              <View style={styles.block}>
                {MODULES.filter((module) => module.group === group).map((module) => {
                  const included = access.modules.includes(module.key);
                  return (
                    <View
                      key={module.key}
                      style={styles.module}
                      accessible
                      accessibilityLabel={`${module.label}: ${included ? "incluido" : "no incluido"}`}
                    >
                      <Icon
                        name={included ? "check" : "minus"}
                        size={18}
                        color={included ? theme.success : theme.muted}
                      />
                      <View style={styles.moduleText}>
                        <Text style={[styles.text, !included && styles.off]}>{module.label}</Text>
                        <Text style={styles.hint}>
                          {included ? module.description : "No incluido en tu plan."}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            </Section>
          ))}
        </>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    block: { padding: 14, gap: 10 },
    name: { color: theme.text, fontSize: 22, fontWeight: "700" },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    text: { color: theme.text, fontSize: 15 },
    off: { color: theme.muted },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    line: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
    module: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
    moduleText: { flex: 1, gap: 2 },
  });
