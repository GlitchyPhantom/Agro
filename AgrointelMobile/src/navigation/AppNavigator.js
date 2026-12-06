import React from 'react';
import { View, StyleSheet } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import DashboardScreen from '../screens/DashboardScreen';
import ScannerScreen from '../screens/ScannerScreen';
import HistoryScreen from '../screens/HistoryScreen';
import ChatScreen from '../screens/ChatScreen';
import FarmPlotsScreen from '../screens/FarmPlotsScreen';
import PlotTimelineScreen from '../screens/PlotTimelineScreen';
import InventoryScreen from '../screens/InventoryScreen';
import VoiceReaderScreen from '../screens/VoiceReaderScreen';
import VoiceToTextScreen from '../screens/VoiceToTextScreen';
import FloatingChatBubble from '../components/FloatingChatBubble';
import SidebarDrawer from '../components/SidebarDrawer';
import { DrawerProvider } from '../context/DrawerContext';
import colors from '../theme/colors';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const TAB_ICONS = {
  Dashboard: { focused: 'home', unfocused: 'home-outline' },
  FarmPlots: { focused: 'location', unfocused: 'location-outline' },
  Scanner: { focused: 'scan', unfocused: 'scan-outline' },
  Inventory: { focused: 'cube', unfocused: 'cube-outline' },
  History: { focused: 'time', unfocused: 'time-outline' },
};

function MainTabs({ navigation }) {
  return (
    <View style={styles.container}>
      <Tab.Navigator
        screenOptions={({ route }) => ({
          headerShown: false,
          tabBarIcon: ({ focused, color }) => {
            const icons = TAB_ICONS[route.name] || { focused: 'ellipse', unfocused: 'ellipse-outline' };
            const iconName = focused ? icons.focused : icons.unfocused;
            return <Ionicons name={iconName} size={22} color={color} />;
          },
          tabBarActiveTintColor: colors.tab.active,
          tabBarInactiveTintColor: colors.tab.inactive,
          tabBarStyle: {
            backgroundColor: colors.tab.background,
            borderTopColor: colors.tab.border,
            borderTopWidth: 1,
            height: 60,
            paddingBottom: 8,
            paddingTop: 6,
            elevation: 8,
            shadowColor: '#000',
            shadowOffset: { width: 0, height: -2 },
            shadowOpacity: 0.06,
            shadowRadius: 8,
          },
          tabBarLabelStyle: {
            fontSize: 9.5,
            fontWeight: '700',
          },
        })}
      >
        <Tab.Screen
          name="Dashboard"
          component={DashboardScreen}
          options={{ tabBarLabel: 'Dashboard' }}
        />
        <Tab.Screen
          name="FarmPlots"
          component={FarmPlotsScreen}
          options={{ tabBarLabel: 'Farm Plots' }}
        />
        <Tab.Screen
          name="Scanner"
          component={ScannerScreen}
          options={{ tabBarLabel: 'Scanner' }}
        />
        <Tab.Screen
          name="Inventory"
          component={InventoryScreen}
          options={{ tabBarLabel: 'Shed Inventory' }}
        />
        <Tab.Screen
          name="History"
          component={HistoryScreen}
          options={{ tabBarLabel: 'History' }}
        />
      </Tab.Navigator>

      {/* Floating AI Bubble that opens full-screen Chatbot */}
      <FloatingChatBubble onPress={() => navigation.navigate('Chat')} />
    </View>
  );
}

export default function AppNavigator() {
  return (
    <DrawerProvider>
      <View style={styles.container}>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="MainTabs" component={MainTabs} />
          <Stack.Screen
            name="PlotTimeline"
            component={PlotTimelineScreen}
            options={{
              animation: 'slide_from_right',
            }}
          />
          <Stack.Screen
            name="VoiceReader"
            component={VoiceReaderScreen}
            options={{
              animation: 'slide_from_right',
            }}
          />
          <Stack.Screen
            name="VoiceToText"
            component={VoiceToTextScreen}
            options={{
              animation: 'slide_from_right',
            }}
          />
          <Stack.Screen
            name="Chat"
            component={ChatScreen}
            options={{
              animation: 'slide_from_bottom',
            }}
          />
        </Stack.Navigator>

        {/* Global Hamburger Sidebar Drawer */}
        <SidebarDrawer />
      </View>
    </DrawerProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg.primary,
  },
});
