import 'package:material_ui/material_ui.dart';
import '../../features/base_regras/base_regras_screen.dart';
import '../../features/saude/saude_screen.dart';
import '../../features/verificar/verificar_screen.dart';
import '../services/health_service.dart';

class AppDestination {
  const AppDestination({
    required this.label,
    required this.icon,
    required this.selectedIcon,
  });

  final String label;
  final IconData icon;
  final IconData selectedIcon;
}

class ResponsiveShell extends StatefulWidget {
  const ResponsiveShell({
    super.key,
    required this.healthService,
  });

  static const double sideNavigationBreakpoint = 760;
  static const double extendedRailBreakpoint = 1080;

  static const List<AppDestination> destinations = [
    AppDestination(
      label: 'Verificar',
      icon: Icons.medication_outlined,
      selectedIcon: Icons.medication,
    ),
    AppDestination(
      label: 'Base & Regras',
      icon: Icons.verified_user_outlined,
      selectedIcon: Icons.verified_user,
    ),
    AppDestination(
      label: 'Status API',
      icon: Icons.monitor_heart_outlined,
      selectedIcon: Icons.monitor_heart,
    ),
  ];

  final HealthService healthService;

  @override
  State<ResponsiveShell> createState() => _ResponsiveShellState();
}

class _ResponsiveShellState extends State<ResponsiveShell> {
  int _selectedIndex = 0;
  HealthStatus? _healthStatus;
  bool _loadingHealth = false;

  @override
  void initState() {
    super.initState();
    _loadHealth();
  }

  Future<void> _loadHealth() async {
    setState(() => _loadingHealth = true);
    final result = await widget.healthService.fetchHealth();
    if (!mounted) return;
    setState(() {
      _healthStatus = result;
      _loadingHealth = false;
    });
  }

  Widget _buildCurrentPage() {
    return switch (_selectedIndex) {
      0 => VerificarScreen(
          healthStatus: _healthStatus,
          loadingHealth: _loadingHealth,
          onRefreshHealth: _loadHealth,
          onOpenHealthTab: () => setState(() => _selectedIndex = 2),
        ),
      1 => BaseRegrasScreen(healthStatus: _healthStatus),
      _ => SaudeScreen(
          healthStatus: _healthStatus,
          loading: _loadingHealth,
          onRefresh: _loadHealth,
        ),
    };
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;

    return LayoutBuilder(
      builder: (context, constraints) {
        final useSideNavigation =
            constraints.maxWidth >= ResponsiveShell.sideNavigationBreakpoint;
        final extendedRail =
            constraints.maxWidth >= ResponsiveShell.extendedRailBreakpoint;
        final currentTitle = ResponsiveShell.destinations[_selectedIndex].label;

        return Scaffold(
          appBar: AppBar(
            title: Row(
              children: [
                Icon(Icons.health_and_safety, color: colors.primary),
                const SizedBox(width: 10),
                Flexible(
                  child: Text(
                    useSideNavigation
                        ? 'InteracaoMed • $currentTitle'
                        : 'InteracaoMed',
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ),
            actions: [
              Padding(
                padding: const EdgeInsets.only(right: 16),
                child: Chip(
                  visualDensity: VisualDensity.compact,
                  label: Text(
                    useSideNavigation ? 'Layout Web' : 'Layout Mobile',
                  ),
                ),
              ),
            ],
          ),
          body: useSideNavigation
              ? Row(
                  children: [
                    NavigationRail(
                      key: const ValueKey('side-navigation-rail'),
                      selectedIndex: _selectedIndex,
                      extended: extendedRail,
                      onDestinationSelected: (index) {
                        setState(() => _selectedIndex = index);
                      },
                      destinations: ResponsiveShell.destinations
                          .map(
                            (d) => NavigationRailDestination(
                              icon: Icon(d.icon),
                              selectedIcon: Icon(d.selectedIcon),
                              label: Text(d.label),
                            ),
                          )
                          .toList(),
                    ),
                    const VerticalDivider(width: 1),
                    Expanded(child: _buildCurrentPage()),
                  ],
                )
              : _buildCurrentPage(),
          bottomNavigationBar: useSideNavigation
              ? null
              : NavigationBar(
                  key: const ValueKey('bottom-navigation-bar'),
                  selectedIndex: _selectedIndex,
                  onDestinationSelected: (index) {
                    setState(() => _selectedIndex = index);
                  },
                  destinations: ResponsiveShell.destinations
                      .map(
                        (d) => NavigationDestination(
                          icon: Icon(d.icon),
                          selectedIcon: Icon(d.selectedIcon),
                          label: d.label,
                        ),
                      )
                      .toList(),
                ),
        );
      },
    );
  }
}
