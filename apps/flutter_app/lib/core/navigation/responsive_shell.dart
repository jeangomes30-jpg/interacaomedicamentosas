import 'package:material_ui/material_ui.dart';
import '../../features/base_regras/base_regras_screen.dart';
import '../../features/listas/listas_screen.dart';
import '../../features/perfis/perfis_screen.dart';
import '../../features/planos/planos_screen.dart';
import '../../features/saude/saude_screen.dart';
import '../../features/verificar/verificar_screen.dart';
import '../auth/auth_controller.dart';
import '../models/api_models.dart';
import '../services/api_client.dart';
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
    required this.apiClient,
    required this.authController,
  });

  static const double sideNavigationBreakpoint = 760;
  static const double extendedRailBreakpoint = 1080;

  static const List<AppDestination> destinations = [
    AppDestination(
      label: 'Verificar',
      icon: Icons.science_outlined,
      selectedIcon: Icons.science,
    ),
    AppDestination(
      label: 'Perfis',
      icon: Icons.person_outline,
      selectedIcon: Icons.person,
    ),
    AppDestination(
      label: 'Listas',
      icon: Icons.medication_outlined,
      selectedIcon: Icons.medication,
    ),
    AppDestination(
      label: 'Planos',
      icon: Icons.workspace_premium_outlined,
      selectedIcon: Icons.workspace_premium,
    ),
    AppDestination(
      label: 'Base & API',
      icon: Icons.verified_user_outlined,
      selectedIcon: Icons.verified_user,
    ),
  ];

  final HealthService healthService;
  final ApiClient apiClient;
  final AuthController authController;

  @override
  State<ResponsiveShell> createState() => _ResponsiveShellState();
}

class _ResponsiveShellState extends State<ResponsiveShell> {
  int _selectedIndex = 0;
  int _systemSubTab = 0; // 0 = Base & Regras, 1 = Status API
  HealthStatus? _healthStatus;
  bool _loadingHealth = false;

  String? _selectedProfileIdForLists;
  String? _selectedListIdForVerify;
  int _verifyTrigger = 0;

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

  void _openListsForProfile(HealthProfileModel profile) {
    setState(() {
      _selectedProfileIdForLists = profile.id;
      _selectedIndex = 2;
    });
  }

  void _openVerifyForList(MedicationListModel list) {
    setState(() {
      _selectedListIdForVerify = list.id;
      _verifyTrigger += 1;
      _selectedIndex = 0;
    });
  }

  Widget _buildSystemTab() {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 4),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 920),
              child: SegmentedButton<int>(
                segments: const [
                  ButtonSegment<int>(
                    value: 0,
                    label: Text('Base & Regras'),
                    icon: Icon(Icons.verified_user_outlined),
                  ),
                  ButtonSegment<int>(
                    value: 1,
                    label: Text('Status API'),
                    icon: Icon(Icons.monitor_heart_outlined),
                  ),
                ],
                selected: {_systemSubTab},
                onSelectionChanged: (sel) {
                  setState(() => _systemSubTab = sel.first);
                },
              ),
            ),
          ),
        ),
        Expanded(
          child: _systemSubTab == 0
              ? BaseRegrasScreen(healthStatus: _healthStatus)
              : SaudeScreen(
                  healthStatus: _healthStatus,
                  loading: _loadingHealth,
                  onRefresh: _loadHealth,
                ),
        ),
      ],
    );
  }

  Widget _buildCurrentPage() {
    return switch (_selectedIndex) {
      0 => VerificarScreen(
          apiClient: widget.apiClient,
          initialListId: _selectedListIdForVerify,
          autoVerifyTrigger: _verifyTrigger,
          onOpenListsTab: () => setState(() => _selectedIndex = 2),
          onOpenPlansTab: () => setState(() => _selectedIndex = 3),
        ),
      1 => PerfisScreen(
          apiClient: widget.apiClient,
          authController: widget.authController,
          onOpenPlansTab: () => setState(() => _selectedIndex = 3),
          onOpenListsForProfile: _openListsForProfile,
        ),
      2 => ListasScreen(
          apiClient: widget.apiClient,
          authController: widget.authController,
          initialProfileId: _selectedProfileIdForLists,
          onOpenPlansTab: () => setState(() => _selectedIndex = 3),
          onOpenProfilesTab: () => setState(() => _selectedIndex = 1),
          onVerifyList: _openVerifyForList,
        ),
      3 => PlanosScreen(
          apiClient: widget.apiClient,
          authController: widget.authController,
        ),
      _ => _buildSystemTab(),
    };
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final user = widget.authController.user;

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
                const SizedBox(width: 8),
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
              if (user != null)
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ActionChip(
                    visualDensity: VisualDensity.compact,
                    label: Text(user.plano.nome),
                    onPressed: () => setState(() => _selectedIndex = 3),
                  ),
                ),
              if (useSideNavigation)
                const Padding(
                  padding: EdgeInsets.only(right: 6),
                  child: Chip(
                    visualDensity: VisualDensity.compact,
                    label: Text('Layout Web'),
                  ),
                ),
              IconButton(
                key: const ValueKey('logout-button'),
                tooltip: 'Sair',
                onPressed: widget.authController.logout,
                icon: const Icon(Icons.logout),
              ),
              const SizedBox(width: 4),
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
